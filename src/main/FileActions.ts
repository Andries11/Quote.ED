import { BrowserWindow, dialog, shell } from 'electron';
import { exportFolder } from './exportPath';
import { copyFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import type { PdfResult } from '../services/PdfService';
import type { SettingsService } from '../services/SettingsService';
import type { BackupService } from '../infra/BackupService';
import type { IpcResult } from '../shared/ipc';
import type { DiagnosticsService } from '../infra/DiagnosticsService';
import { diagnosticsFileName, diagnosticsFolder } from '../infra/DiagnosticsService';
import { backupFileName } from './backupName';
import { PreviewFolder } from './PreviewFolder';
import { GuideFiles, type GuideLanguage } from './GuideFiles';
import type { PdfViewer } from './PdfPreviewWindow';

export interface AppDirs { data: string; logos: string; exports: string; backups: string }

/** Shown when a PDF cannot be written: usually it is open in a viewer, or the folder is locked or read-only. */
const LOCKED_PDF = 'The PDF could not be saved. If it is open in another program, close it and try again, or pick a different folder.';

/** Everything that needs a native dialog or the file system lives here, away from the business services. */
export class FileActions {
  /**
   * @param dirs the folders the app uses (data, logos, exports, backups)
   * @param settings the settings service (to check a chosen logo)
   * @param backup the backup service
   * @param diagnostics the diagnostics service (builds the support file)
   * @param previews the temporary preview folder (cleared at start and quit)
   * @param guides where the two user-guide PDFs are
   * @param viewer shows a PDF in the app's own window (#570); the default hands the file to the system's PDF program
   */
  constructor(private readonly dirs: AppDirs, private readonly settings: SettingsService, private readonly backup: BackupService, private readonly diagnostics: DiagnosticsService, private readonly previews: PreviewFolder = new PreviewFolder(), private readonly guides: GuideFiles = new GuideFiles(''),
    private readonly viewer: PdfViewer = { open: p => shell.openPath(p), release: () => undefined }) {}

  /**
   * Lets the user pick a logo and keeps our own copy of it.
   * @param win the window the dialog belongs to
   * @returns the stored logo path, or null if the user cancelled
   */
  async pickLogo(win: BrowserWindow): Promise<IpcResult<string | null>> {
    const r = await dialog.showOpenDialog(win, { title: 'Choose your logo', properties: ['openFile'], filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg'] }] });
    if (r.canceled || !r.filePaths[0]) return { ok: true, value: null };
    const error = this.settings.validateLogoPath(r.filePaths[0]);
    if (error) return { ok: false, message: error };
    mkdirSync(this.dirs.logos, { recursive: true });
    const stored = join(this.dirs.logos, `logo${extname(r.filePaths[0]).toLowerCase()}`);
    copyFileSync(r.filePaths[0], stored); // keep our own copy so the logo survives the original being moved
    return { ok: true, value: stored };
  }

  /**
   * Writes a PDF to the preview folder and shows it in the app's own preview window (#570).
   * @param pdf the rendered quote or invoice
   * @returns the file path, or a friendly error if the file could not be written or shown
   */
  async previewPdf(pdf: PdfResult): Promise<IpcResult> {
    const file = join(this.previews.path, pdf.fileName);   // cleared at start and quit (#149)
    this.viewer.release();                                  // an earlier preview of the same file must let go of it first
    try { writeFileSync(file, pdf.data); } catch { return { ok: false, message: LOCKED_PDF }; }
    const err = await this.viewer.open(file, pdf.fileName);
    return err ? { ok: false, message: 'The PDF was created but could not be shown.' } : { ok: true, value: file };
  }

  /**
   * Asks where to save a PDF and writes it there.
   * @param win the window the dialog belongs to
   * @param pdf the rendered quote or invoice
   * @returns the saved path, or null if the user cancelled
   */
  async savePdf(win: BrowserWindow, pdf: PdfResult): Promise<IpcResult<string | null>> {
    const folder = exportFolder(this.dirs.exports, pdf.kind, pdf.folder);   // Exports\Quotes|Invoices\<customer> (#244)
    try { mkdirSync(folder, { recursive: true }); } catch { return { ok: false, message: LOCKED_PDF }; }
    const r = await dialog.showSaveDialog(win, { title: 'Save PDF', defaultPath: join(folder, pdf.fileName), filters: [{ name: 'PDF', extensions: ['pdf'] }] });
    if (r.canceled || !r.filePath) return { ok: true, value: null };
    try { writeFileSync(r.filePath, pdf.data); } catch { return { ok: false, message: LOCKED_PDF }; }
    return { ok: true, value: r.filePath };
  }

  /**
   * Asks where to save a backup and writes the single-file backup there.
   * @param win the window the dialog belongs to
   * @returns the saved path, or null if the user cancelled
   */
  async createBackup(win: BrowserWindow): Promise<IpcResult<string | null>> {
    mkdirSync(this.dirs.backups, { recursive: true });
    const r = await dialog.showSaveDialog(win, { title: 'Save backup', defaultPath: join(this.dirs.backups, backupFileName(new Date())), filters: [{ name: 'Backup', extensions: ['sqlite'] }] });
    if (r.canceled || !r.filePath) return { ok: true, value: null };
    await this.backup.createBackup(r.filePath);
    return { ok: true, value: r.filePath };
  }

  /**
   * Asks which backup to restore, checks it, asks for confirmation, then restores it safely.
   * @param win the window the dialog belongs to
   * @returns true if the data was replaced, false if the user cancelled
   */
  async restoreBackup(win: BrowserWindow): Promise<IpcResult<boolean>> {
    const r = await dialog.showOpenDialog(win, { title: 'Choose a backup to restore', properties: ['openFile'], defaultPath: this.dirs.backups, filters: [{ name: 'Backup', extensions: ['sqlite'] }] });
    if (r.canceled || !r.filePaths[0]) return { ok: true, value: false };
    this.backup.validateBackup(r.filePaths[0]); // throws ValidationError before anything is touched
    const confirm = await dialog.showMessageBox(win, {
      type: 'warning', buttons: ['Restore', 'Cancel'], defaultId: 1, cancelId: 1, title: 'Restore backup',
      message: 'Replace all current data with this backup?', detail: 'A safety copy of your current data is kept next to the database file.',
    });
    if (confirm.response !== 0) return { ok: true, value: false };
    await this.backup.restoreBackup(r.filePaths[0]);
    return { ok: true, value: true };
  }

  /**
   * Opens the data folder in the file explorer.
   * @returns the folder path
   */
  async openDataFolder(): Promise<IpcResult> {
    await shell.openPath(this.dirs.data);
    return { ok: true, value: this.dirs.data };
  }

  /**
   * Saves the diagnostics bundle (logs and system facts, no customer data, no database) where the user chooses.
   * @param win the window the save dialog belongs to
   * @returns the saved file's path, or null if the user cancelled
   */
  async exportDiagnostics(win: BrowserWindow): Promise<IpcResult<string | null>> {
    const folder = diagnosticsFolder(this.dirs.exports);   // Exports\Diagnostics (#250)
    mkdirSync(folder, { recursive: true });
    const r = await dialog.showSaveDialog(win, { title: 'Save diagnostics file', defaultPath: join(folder, diagnosticsFileName(new Date())), filters: [{ name: 'Text', extensions: ['txt'] }] });
    if (r.canceled || !r.filePath) return { ok: true, value: null };
    writeFileSync(r.filePath, this.diagnostics.buildBundle(), 'utf8');
    return { ok: true, value: r.filePath };
  }

  /** @returns the log folder's path after opening it in the file explorer */
  async openLogFolder(): Promise<IpcResult> {
    const dir = join(this.dirs.data, 'logs');
    await shell.openPath(dir);
    return { ok: true, value: dir };
  }

  /**
   * Opens one of the two user guides in the app's own preview window (tickets #171, #570).
   * @param language the validated language, "en" or "af"
   * @returns the file path, or a friendly error when the file is missing or no PDF viewer could open it
   */
  async openGuide(language: GuideLanguage): Promise<IpcResult> {
    const file = this.guides.pathFor(language);
    if (!existsSync(file)) return { ok: false, message: 'The guide file was not found. Please ask your developer to reinstall the app.' };
    const err = await this.viewer.open(file, 'User guide');
    return err ? { ok: false, message: 'The guide could not be opened.' } : { ok: true, value: file };
  }
}
