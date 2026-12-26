import { ValidationError } from '../domain/errors';
import { compareVersions } from '../domain/Changelog';
import type { Logger } from '../infra/Logger';
import type { AppPreferences } from './AppPreferences';

/** The few things we use from electron-updater's autoUpdater. A small interface so the logic is testable without the network. */
export interface UpdaterPort {
  autoDownload: boolean;
  autoInstallOnAppQuit: boolean;
  allowPrerelease: boolean;
  allowDowngrade: boolean;
  /**
   * Asks the update source whether a newer version exists.
   * @returns whatever the updater returns (not used)
   */
  checkForUpdates(): Promise<unknown>;
  /**
   * Listens to an updater event.
   * @param event the event name, for example "update-downloaded"
   * @param listener called with the event's data
   * @returns the updater, for chaining
   */
  on(event: string, listener: (...args: any[]) => void): unknown;
  /**
   * Closes the app, runs the downloaded installer and starts the app again (#495). Absent on stand-ins that never install.
   * @param isSilent true to run the installer without its own windows
   * @param isForceRunAfter true to start the app again when the installer is done
   */
  quitAndInstall?(isSilent?: boolean, isForceRunAfter?: boolean): void;
}

/** After the user presses Install, wait this long before closing the app, so the screen can draw the "installing" bar (#495). */
export const INSTALL_DELAY_MS = 1500;

/** A check that has not finished after this long is treated as offline, so a hung network can never leave the app "checking" forever (#75). */
export const UPDATE_CHECK_TIMEOUT_MS = 60_000;

export type UpdateState = 'unavailable' | 'disabled' | 'idle' | 'checking' | 'downloading' | 'ready' | 'installing' | 'up-to-date' | 'offline';

export interface UpdateStatus {
  state: UpdateState;
  enabled: boolean;
  currentVersion: string;
  availableVersion: string | null;
  progressPercent: number | null;
  /** Friendly text for the Settings screen. Never contains technical error details. */
  message: string;
}

/**
 * Optional auto-update from this project's public GitHub Releases (issue #31). The ONLY network call the app makes.
 * - On by default, checked once at start, with a switch to turn it off; "Check now" is an explicit user action.
 * - Offline or any failure is silent: logged, shown as a friendly status, never thrown.
 * - New versions download in the background and install when the app is next closed. This class never restarts the app.
 * - Only the installed app updates; a development run never touches the updater.
 */
export class UpdateService {
  /** The result of the most recent check. Whether something is downloading or already downloaded is tracked separately below. */
  private base: UpdateState;
  private downloading = false;
  private available: string | null = null;        // the version being downloaded
  private downloaded: string | null = null;       // the version whose installer is ready; it installs on quit whatever later checks say
  private progress: number | null = null;
  private inFlight: Promise<void> | null = null;
  private shown: Promise<void> = Promise.resolve();   // what callers wait for: the real check or the display timeout, whichever comes first
  private started = false;
  private installing = false;                    // the user pressed Install: the app is about to close and restart (#495)
  private checkedOnce = false;
  private manualCheck = false;                    // the user pressed "Check now" while automatic updates are off

  /**
   * @param updater the updater (real, or a fake in tests)
   * @param prefs where the on/off switch is kept
   * @param logger where failures are logged
   * @param opts the running version and whether this is the installed app
   */
  constructor(
    private readonly updater: UpdaterPort,
    private readonly prefs: AppPreferences,
    private readonly logger: Logger,
    private readonly opts: { currentVersion: string; isPackaged: boolean },
  ) {
    this.base = this.initialState();
  }

  /** Configures the updater, listens to its events, and checks ONCE (if enabled and no check has happened yet). Safe to call more than once. */
  start(): void {
    this.attach();
    if (this.opts.isPackaged && this.enabled() && !this.checkedOnce) void this.check();
  }

  /**
   * What the Settings screen shows.
   * @returns the current state, versions, progress and a friendly message
   */
  status(): UpdateStatus {
    const state = this.state();
    return {
      state, enabled: this.enabled(), currentVersion: this.opts.currentVersion,
      availableVersion: this.downloading ? this.available : this.downloaded,
      progressPercent: this.downloading ? this.progress : this.downloaded ? 100 : null,
      message: this.message(state),
    };
  }

  /**
   * The user pressed "Check now": works even when automatic checking is off, and an update found then may install on quit.
   * @returns the status after the check
   */
  async checkNow(): Promise<UpdateStatus> {
    this.attach();
    if (this.opts.isPackaged) {
      if (!this.enabled()) { this.manualCheck = true; this.updater.autoInstallOnAppQuit = true; }   // the user asked, so an update found now may install on quit
      await this.check();
    }
    return this.status();
  }

  /**
   * Turns automatic updates on or off. Called from the screen, so the value is untrusted. Turning it OFF drops any pending download and ignores later updater events; turning it ON (from off) checks now.
   * @param enabled must be true or false
   * @returns the new status
   * @throws ValidationError("Invalid setting.") for anything but a boolean
   */
  setEnabled(enabled: unknown): UpdateStatus {
    if (typeof enabled !== 'boolean') throw new ValidationError('Invalid setting.');
    this.attach();
    if (this.installing) return this.status();   // the user already pressed Install: the app is closing, nothing can change that now
    const was = this.enabled();
    this.prefs.update({ autoUpdate: enabled });
    if (this.opts.isPackaged) {
      if (!enabled) this.discardPending();
      else if (!was) { this.manualCheck = false; this.updater.autoInstallOnAppQuit = true; this.base = 'idle'; void this.check(); }
    }
    return this.status();
  }

  /**
   * The user pressed Install (#495): after a short pause the app closes, the installer runs with its progress window (#471) and the app starts again by itself when it is done.
   * Pressing it again does nothing more. Only the installed app can do this, and only once a download has finished.
   * @returns the status, now "installing"
   * @throws ValidationError("There is no downloaded update to install.") when no update has finished downloading
   */
  install(): UpdateStatus {
    if (this.installing) return this.status();
    if (!this.opts.isPackaged || this.downloaded === null || !this.updater.quitAndInstall) throw new ValidationError('There is no downloaded update to install.');
    this.installing = true;
    this.logger.info('installing the downloaded update', { version: this.downloaded });
    setTimeout(() => { try { this.updater.quitAndInstall?.(false, true); } catch (e) { this.installing = false; this.fail(e); } }, INSTALL_DELAY_MS);
    return this.status();
  }

  // ---- internals ----

  /** Owner decision (#81): "off" means off. A pending or running download is dropped, nothing installs on quit, later update events are ignored. */
  private discardPending(): void {
    this.manualCheck = false;
    this.updater.autoInstallOnAppQuit = false;
    this.downloading = false; this.downloaded = null; this.available = null; this.progress = null;
    this.base = 'disabled';
  }

  /**
   * Whether updater events are acted on: while updates are on, or the user just pressed "Check now".
   * @returns true when events count
   */
  private listening(): boolean { return this.enabled() || this.manualCheck; }

  /**
   * @returns true when automatic updates are switched on
   */
  private enabled(): boolean { return this.prefs.get().autoUpdate; }

  /**
   * @returns the state at start: unavailable in development, otherwise idle or disabled
   */
  private initialState(): UpdateState {
    if (!this.opts.isPackaged) return 'unavailable';
    return this.enabled() ? 'idle' : 'disabled';
  }

  /**
   * What the user sees. A download in progress or a finished one takes precedence over the latest check, so a later "no update" or "offline" cannot hide an update that is on its way.
   * @returns the state to show
   */
  private state(): UpdateState {
    if (!this.opts.isPackaged) return 'unavailable';
    if (this.installing) return 'installing';
    if (this.downloading) return 'downloading';
    if (this.downloaded !== null) return 'ready';
    return this.base;
  }

  /**
   * Accepts only a real, strictly newer major.minor.patch: never a downgrade, a repeat or something unparseable.
   * @param version the version the updater reported
   * @param event the event name, for the log
   * @returns true when the version may be used
   */
  private acceptable(version: unknown, event: string): version is string {
    const ok = typeof version === 'string' && /^\d+\.\d+\.\d+$/.test(version) && compareVersions(version, this.opts.currentVersion) > 0;
    if (!ok) this.logger.warn('ignored an update that is not newer than the running version', { event, version: typeof version === 'string' ? version : typeof version, current: this.opts.currentVersion });
    return ok;
  }

  /**
   * Configures the updater and listens to its events (once).
   */
  private attach(): void {
    if (this.started) return;
    this.started = true;
    this.updater.autoDownload = true;           // download in the background
    this.updater.autoInstallOnAppQuit = true;   // install when the app is next closed: no prompt, no forced restart
    this.updater.allowPrerelease = false;       // stable releases only
    this.updater.allowDowngrade = false;        // never go backwards (also enforced below, in our own code)
    this.updater.on('checking-for-update', () => { if (this.listening()) this.base = 'checking'; });
    this.updater.on('update-available', (info?: { version?: unknown }) => {
      if (!this.listening()) return;
      if (!this.acceptable(info?.version, 'update-available')) return;
      if (this.downloaded !== null && compareVersions(info!.version as string, this.downloaded) <= 0) return;   // already have this one or a newer one
      this.downloading = true; this.available = info!.version as string; this.progress = 0;
    });
    this.updater.on('update-not-available', () => { if (!this.listening()) return; this.base = 'up-to-date'; this.downloading = false; });
    this.updater.on('download-progress', (p?: { percent?: number }) => { if (!this.listening() || !this.downloading) return; this.progress = Math.max(0, Math.min(100, Math.round(Number(p?.percent) || 0))); });
    this.updater.on('update-downloaded', (info?: { version?: unknown }) => {
      if (!this.listening()) return;
      if (!this.acceptable(info?.version, 'update-downloaded')) return;
      this.downloading = false; this.downloaded = info!.version as string; this.available = this.downloaded; this.progress = 100;
    });
    this.updater.on('error', (e: unknown) => this.fail(e));
  }

  /**
   * One check at a time; failures never escape. The timeout only changes what the screen shows (and releases the caller): the real check keeps its
   * place in `inFlight` until it settles, so a slow check can never overlap with a second one (#266).
   * @returns a promise that settles when the check finishes or the display timeout passes
   */
  private check(): Promise<void> {
    this.checkedOnce = true;
    if (this.inFlight) return this.shown;
    this.base = 'checking';
    let settled = false;
    const real = (async () => {
      try {
        await this.updater.checkForUpdates();
        if (this.base === 'checking') this.base = 'up-to-date';
      } catch (e) {
        this.fail(e);
      } finally {
        settled = true;
        this.inFlight = null;
        this.endManualCheck();
      }
    })();
    if (!settled) this.inFlight = real;   // an updater that throws at once has already finished here; holding it would block every later check (#285)
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timedOut = new Promise<void>(resolve => {
      timer = setTimeout(() => { if (this.inFlight === real) this.fail(new Error('update check timed out')); resolve(); }, UPDATE_CHECK_TIMEOUT_MS);
    });
    this.shown = Promise.race([real, timedOut]).finally(() => clearTimeout(timer));
    return this.shown;
  }

  /** After a manual check made while updates are off: when it found nothing to download, go back to "off" (nothing installs on quit, later events are ignored). */
  private endManualCheck(): void {
    if (!this.manualCheck || this.enabled() || this.downloading || this.downloaded !== null) return;
    this.manualCheck = false;
    this.updater.autoInstallOnAppQuit = false;
  }

  /**
   * Logs a failed check or download and, unless updates are switched off, shows the friendly "offline" state. A download that fails after a
   * "Check now" made while updates are off also ends that manual check, so nothing installs on quit.
   * @param e what went wrong
   */
  private fail(e: unknown): void {
    this.logger.warn('update check failed', { error: e instanceof Error ? e.message : String(e) });
    if (!this.listening()) return;               // switched off: a late failure must not change what the screen says (#118)
    this.downloading = false;                    // an interrupted download falls back to any finished one
    this.base = 'offline';
    if (!this.inFlight) this.endManualCheck();   // a download that fails after a manual check has ended: back to "off" (#285); a running check does this when it ends
  }

  /**
   * @param state the state to describe
   * @returns the friendly text for the Settings screen (never technical details)
   */
  private message(state: UpdateState): string {
    const v = this.opts.currentVersion;
    switch (state) {
      case 'unavailable': return 'Updates only work in the installed app.';
      case 'disabled': return 'Automatic updates are switched off.';
      case 'idle': return 'Waiting to check for updates.';
      case 'checking': return 'Checking for updates…';
      case 'up-to-date': return `You have the latest version (v${v}).`;
      case 'downloading': return `Downloading version ${this.available ?? ''}${this.progress !== null ? ` (${this.progress}%)` : ''}…`.replace(/\s+…/, '…');
      case 'installing': return `Installing version ${this.downloaded}… The app will close and open again by itself. Please wait.`;
      case 'ready': return `Version ${this.downloaded} is ready. It will be installed when you close the app.`;
      case 'offline': return 'Could not check for updates. This is normal when you are offline.';
    }
  }
}
