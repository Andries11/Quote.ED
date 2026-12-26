import { app, BrowserWindow, dialog, ipcMain, Menu } from 'electron';
import { moveLegacyDocumentsFolder } from './documentsFolder';
import { basename, dirname, join } from 'node:path';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { hostname } from 'node:os';
import { autoUpdater } from 'electron-updater'; // the ONLY place the app touches the internet (optional update check, issue #31); LAN sync between paired PCs: src/infra/LanLink.ts, LanDiscovery.ts (#383)
import { Database } from '../infra/Database';
import { Logger } from '../infra/Logger';
import { RunMarker } from '../infra/RunMarker';
import { AppContainer } from './AppContainer';
import { AppPreferences } from './AppPreferences';
import { sweepAtStart } from './startupSweep';
import { PdfPreviewWindow } from './PdfPreviewWindow';
import type { UpdaterPort } from './UpdateService';
import { IpcRouter } from './IpcRouter';
import { IPC_ALLOWLIST } from './ipcAllowlist';
import { windowTitle } from './windowTitle';
import { userDataOverride } from './appIdentity';
import { DATABASE_FILE, PRE_V05_DATA_FOLDER, lastChangedDay, logosFolderOf, resolveDataFolder, type DataSet, type Summary } from './dataFolder';
import { peekRecordCounts } from '../infra/peekRecordCounts';
import { previousRunCrashedMessage, startupFailureMessage, twoDataSetsQuestion, unexpectedProblemMessage } from './startupMessage';
import { makeUncaughtHandler } from './uncaughtNotice';
import { IpcRegistrar } from './IpcRegistrar';
import { SenderGuard } from './SenderGuard';
import { AppDirs, FileActions } from './FileActions';
import { PreviewFolder } from './PreviewFolder';
import { GuideFiles } from './GuideFiles';

/** Electron shell: window lifecycle + wiring. Business logic lives in services, never here. */
class Application {
  private win: BrowserWindow | null = null;
  private logger!: Logger;
  private container!: AppContainer;
  private router!: IpcRouter;
  private files!: FileActions;
  private marker!: RunMarker;
  private readonly previews = new PreviewFolder();   // preview PDFs hold customer data: cleared at start and quit (#149)
  private dataChoice: { use: DataSet; reason: string } | null = null;   // which data folder was opened and why, written to the log once it is open (#183)

  /**
   * Starts the application: single-instance lock, data folder pin, then the window when Electron is ready.
   */
  start(): void {
    const dataHome = userDataOverride(app.getPath('appData'), app.commandLine.hasSwitch('user-data-dir'));
    if (dataHome) app.setPath('userData', dataHome);   // pinned so a product rename cannot move it (#111); which data folder to open is decided in boot() (#183)
    if (!app.requestSingleInstanceLock()) { app.quit(); return; }
    app.on('second-instance', () => { if (this.win) { if (this.win.isMinimized()) this.win.restore(); this.win.focus(); } });
    app.whenReady().then(() => this.boot()).catch(e => this.fatal(e));
    app.on('window-all-closed', () => app.quit());
  }

  /**
   * Wires everything together once Electron is ready: logger, crash marker, database, services, IPC and the window.
   */
  private boot(): void {
    const data = this.dataFolder();
    if (data === null) { app.quit(); return; }                  // the user closed the "which data?" question: open nothing (#183)
    const home = moveLegacyDocumentsFolder(app.getPath('documents'));   // Documents\Leather Quoting becomes Documents\QuoteED (#244)
    const dirs: AppDirs = { data, logos: logosFolderOf(join(data, DATABASE_FILE)), exports: join(home.folder, 'Exports'), backups: join(home.folder, 'Backups') };
    mkdirSync(data, { recursive: true });
    this.logger = new Logger(join(data, 'logs', 'app.log'), { version: app.getVersion() });
    if (home.outcome === 'moved' || home.outcome === 'both-exist' || home.outcome === 'failed') this.logger.info('documents folder', { outcome: home.outcome });
    this.marker = new RunMarker(join(data, 'logs', 'running.marker'));
    const crashed = this.marker.begin();
    if (crashed) this.logger.warn('previous run did not exit cleanly (crash, power cut or forced close)');
    this.logger.info('app started', { packaged: app.isPackaged, electron: process.versions.electron, node: process.versions.node, platform: process.platform,
      dataFolder: basename(dirname(data)), ...(this.dataChoice ? { dataSet: this.dataChoice.use, dataReason: this.dataChoice.reason } : {}) });
    this.previews.clear();
    app.on('before-quit', () => { void this.container?.syncService?.stop(); this.logger.info('app quit'); this.logger.flush(); this.marker.end(); this.previews.clear(); });
    // Tell the user once (#267): log and flush, then a plain dialog with Keep working / Close Quote.ED.
    process.on('uncaughtException', makeUncaughtHandler({
      log: e => this.logger.error('uncaught exception', e), flush: () => this.logger.flush(), quit: () => app.quit(),
      ask: async () => { const m = unexpectedProblemMessage(); return (await dialog.showMessageBox({ type: 'error', title: m.title, message: m.message, detail: m.detail, buttons: m.buttons, defaultId: 0, cancelId: 0, noLink: true })).response; },
    }));
    process.on('unhandledRejection', e => this.logger.error('unhandled rejection', e));

    const dbPath = join(data, DATABASE_FILE);
    const existingInstall = existsSync(dbPath);                  // decided BEFORE the database is created, so a first run is not mistaken for an upgrade
    const db = new Database(dbPath, this.logger);
    db.open();
    const preferences = new AppPreferences(join(data, 'preferences.json'), reason => this.logger.warn('preferences file could not be read, using defaults (updates stay on)', { reason }));
    this.container = new AppContainer(db, this.logger, undefined, {
      updater: this.updater(),
      preferences,
      appVersion: app.getVersion(),
      isPackaged: app.isPackaged,
      readChangelog: () => { try { return readFileSync(join(app.getAppPath(), 'CHANGELOG.md'), 'utf8'); } catch { return null; } },
      isExistingInstall: existingInstall,
      backupsDir: dirs.backups,
      sync: { file: join(data, 'sync.json'), pcName: hostname() },
    });
    sweepAtStart(this.container.backupService, preferences);   // backup check copies hold customer data: removed at start (#263); old temp folders only until gone once (#303)
    this.container.repositories.tombstones.removeLineTombstones();   // line deletion records v0.6.2 stored on every save are removed at start (#407)
    this.container.repositories.sync.sweepReceived();   // what sync remembers of records that are gone is removed at start (#547)
    this.container.repositories.sync.replaced.prune();   // replaced edits past their size or age cap are dropped at start (#547)
    this.sweepStatuses();                                        // Expired and Overdue are rechecked at start (#179) and then every hour while the app stays open
    setInterval(() => this.sweepStatuses(), 60 * 60 * 1000).unref();
    this.router = new IpcRouter(this.container.ipcServices, IPC_ALLOWLIST, this.logger);
    this.files = new FileActions(dirs, this.container.settingsService, this.container.backupService, this.container.diagnosticsService, this.previews,
      new GuideFiles(app.isPackaged ? join(process.resourcesPath, 'user-guide') : join(app.getAppPath(), 'docs', 'user-guide')), new PdfPreviewWindow(() => this.win));
    this.registerIpc();
    Menu.setApplicationMenu(null);
    this.createWindow();
    if (crashed) { const m = previousRunCrashedMessage(); void dialog.showMessageBox({ type: 'info', buttons: ['OK'], title: m.title, message: m.message, detail: m.detail }).catch(() => undefined); }   // #99: never blocks start-up
    this.container.updateService?.start();                       // checks once if enabled; never blocks startup and never throws
    void this.container.syncService?.start();                    // only when this PC is in a sync group with sync on (#383); never throws
  }

  /** Marks expired quotes and overdue invoices (#179). Never throws: a failed sweep only means the statuses are rechecked next time. */
  private sweepStatuses(): void {
    try {
      const r = this.container.statusSweepService.run();
      if (r.quotesExpired || r.invoicesOverdue) this.logger.info('statuses updated', { ...r });
    } catch (e) { this.logger.warn('status check failed', { error: String(e) }); }
  }

  /**
   * Finds the data folder that already holds the user's data (#183): v0.4.0 and earlier used %APPDATA%\leather-quoting-system, v0.5.0 and
   * later %APPDATA%\Leather Quoting System. Reads only; when both hold records the user is asked once. A --user-data-dir switch (the tests) decides alone.
   * @returns the data folder to open, or null when the user closed the question without choosing
   */
  private dataFolder(): string | null {
    if (app.commandLine.hasSwitch('user-data-dir')) return join(app.getPath('userData'), 'data');
    const userData = app.getPath('userData');
    const picked = resolveDataFolder(
      { current: join(userData, 'data'), older: join(app.getPath('appData'), PRE_V05_DATA_FOLDER, 'data'), choiceFile: join(userData, 'data-folder.json') },
      { count: peekRecordCounts, lastChanged: lastChangedDay, ask: sets => this.askDataSet(sets) },
    );
    if (picked) this.dataChoice = { use: picked.use, reason: picked.reason };
    return picked ? picked.folder : null;
  }

  /**
   * Asks which of two sets of data to open (#183). Runs before the window exists, so the question stands on its own.
   * @param sets what each set holds (counts and dates only)
   * @returns the chosen set, or null when the user chose to close the app
   */
  private askDataSet(sets: { current: Summary; older: Summary }): DataSet | null {
    const q = twoDataSetsQuestion(sets);
    const pressed = dialog.showMessageBoxSync({ type: 'question', title: q.title, message: q.message, detail: q.detail, buttons: q.buttons, defaultId: 0, cancelId: q.buttons.length - 1, noLink: true });
    return q.answers[pressed] ?? null;
  }

  /**
   * Chooses the updater: the real one only in the installed app, an inert stand-in in development so it can never reach the network.
   * @returns the updater the update service uses
   */
  private updater(): UpdaterPort {
    if (!app.isPackaged) return { autoDownload: false, autoInstallOnAppQuit: false, allowPrerelease: false, allowDowngrade: false, checkForUpdates: async () => null, on: () => undefined };
    autoUpdater.logger = { info: m => this.logger.info(String(m)), warn: m => this.logger.warn(String(m)), error: m => this.logger.warn(String(m)) };
    return autoUpdater as unknown as UpdaterPort;
  }

  /**
   * Registers every IPC handler behind the sender check.
   */
  private registerIpc(): void {
    const win = () => this.win!;
    const guard = new SenderGuard(() => (this.win && !this.win.isDestroyed() ? this.win.webContents.id : null), join(__dirname, '..', 'ui', 'index.html'));
    new IpcRegistrar({
      guard, router: this.router, logger: this.logger, pdf: this.container.pdfService,
      files: {
        pickLogo: () => this.files.pickLogo(win()), previewPdf: pdf => this.files.previewPdf(pdf), savePdf: pdf => this.files.savePdf(win(), pdf),
        createBackup: () => this.files.createBackup(win()), restoreBackup: () => this.files.restoreBackup(win()), openDataFolder: () => this.files.openDataFolder(),
        exportDiagnostics: () => this.files.exportDiagnostics(win()), openLogFolder: () => this.files.openLogFolder(), openGuide: language => this.files.openGuide(language),
      },
    }).register(ipcMain);
  }

  /**
   * Creates the main window, logs window problems, and opens the app straight on the Dashboard (no login).
   */
  private createWindow(): void {
    // #332: spellcheck is off. Electron would download dictionaries from the Chromium CDN, a second outbound request the app must not make.
    this.win = new BrowserWindow({
      width: 1200, height: 800, minWidth: 900, minHeight: 600, title: windowTitle(app.getVersion()), show: false,
      webPreferences: { preload: join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false },
    });
    this.win.once('ready-to-show', () => this.win?.show());
    // Every screen sets its own page title; the window title bar shows it with the app version after the name (#59).
    this.win.on('page-title-updated', (e, title) => { e.preventDefault(); this.win?.setTitle(windowTitle(app.getVersion(), title)); });
    this.win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    this.win.webContents.on('will-navigate', e => e.preventDefault());
    // #97: window and renderer problems go to the log (names and codes only).
    this.win.webContents.on('render-process-gone', (_e, d) => this.logger.error('render process gone', undefined, { reason: d.reason, exitCode: d.exitCode }));
    this.win.webContents.on('did-fail-load', (_e, code, desc) => this.logger.error('page failed to load', undefined, { code, desc }));
    this.win.on('unresponsive', () => this.logger.warn('window unresponsive'));
    app.on('child-process-gone', (_e, d) => this.logger.warn('child process gone', { type: d.type, reason: d.reason }));
    void this.win.loadFile(join(__dirname, '..', 'ui', 'index.html')); // opens straight to the Dashboard: no login (spec §2.2)
  }

  /**
   * Reports a start-up failure in the log and a dialog, then quits.
   * @param e what went wrong
   */
  private fatal(e: unknown): void {
    this.logger?.error('startup failed', e);
    dialog.showErrorBox('Quote.ED could not start', startupFailureMessage(e));
    app.quit();
  }
}

new Application().start();
