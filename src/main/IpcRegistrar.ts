import { Logger } from '../infra/Logger';
import { CHANNELS, IpcResult, PdfAction, PdfKind } from '../shared/ipc';
import type { PdfResult } from '../services/PdfService';
import type { SenderEvent, SenderGuard } from './SenderGuard';
import { ValidationError } from '../domain/errors';
import { isRecordId } from './ipcArgs';
import { GuideFiles, type GuideLanguage } from './GuideFiles';
import type { IpcRouter } from './IpcRouter';

export interface IpcLike { handle(channel: string, listener: (event: SenderEvent, ...args: any[]) => unknown): void }

/** Native-dialog / file-system operations, with the window already bound by the caller. */
export interface FilesPort {
  /**
   * Lets the user pick a logo.
   * @returns the stored logo path, or null if cancelled
   */
  pickLogo(): Promise<IpcResult>;
  /**
   * Opens a PDF in the system viewer.
   * @param pdf the rendered quote or invoice
   * @returns the file path, or an error
   */
  previewPdf(pdf: PdfResult): Promise<IpcResult>;
  /**
   * Asks where to save a PDF and writes it.
   * @param pdf the rendered quote or invoice
   * @returns the saved path, or null if cancelled
   */
  savePdf(pdf: PdfResult): Promise<IpcResult>;
  /**
   * Asks where to save a backup and writes it.
   * @returns the saved path, or null if cancelled
   */
  createBackup(): Promise<IpcResult>;
  /**
   * Asks which backup to restore and restores it safely.
   * @returns true if the data was replaced
   */
  restoreBackup(): Promise<IpcResult>;
  /**
   * Opens the data folder.
   * @returns the folder path
   */
  openDataFolder(): Promise<IpcResult>;
  /**
   * Saves the diagnostics file where the user chooses.
   * @returns the saved path, or null if cancelled
   */
  exportDiagnostics(): Promise<IpcResult>;
  /**
   * Opens the log folder.
   * @returns the folder path
   */
  openLogFolder(): Promise<IpcResult>;
  /**
   * Opens a user guide in the system PDF viewer.
   * @param language the validated language, "en" or "af"
   * @returns the file path, or a friendly error
   */
  openGuide(language: GuideLanguage): Promise<IpcResult>;
}
export interface PdfPort { renderQuote(id: number): Promise<PdfResult>; renderInvoice(id: number): Promise<PdfResult> }

const DENIED: IpcResult = { ok: false, message: 'Request not allowed.' };

/**
 * Registers every privileged IPC handler behind the SAME sender check (issue #8). There is deliberately no way to
 * register a handler here without going through `guarded`. No Electron import, so the wiring is unit-tested.
 */
export class IpcRegistrar {
  /**
   * @param deps the sender check, router, file actions, PDF renderer and logger
   */
  constructor(private readonly deps: { guard: SenderGuard; router: IpcRouter; files: FilesPort; pdf: PdfPort; logger: Logger }) {}

  /**
   * Registers every privileged handler, each behind the same sender check.
   * @param ipc Electron's `ipcMain` (or a stand-in in tests)
   */
  register(ipc: IpcLike): void {
    const { router, files, pdf } = this.deps;
    this.guarded(ipc, CHANNELS.call, 'call', (_e, service, method, args) => router.dispatch(service, method, args));
    this.guarded(ipc, CHANNELS.pickLogo, 'pickLogo', () => files.pickLogo());
    this.guarded(ipc, CHANNELS.pdf, 'pdf', async (_e, kind: PdfKind, id: number, action: PdfAction) => {
      if ((kind !== 'quote' && kind !== 'invoice') || !isRecordId(id) || (action !== 'preview' && action !== 'save')) throw new ValidationError('Bad request.');
      const doc = kind === 'quote' ? await pdf.renderQuote(id) : await pdf.renderInvoice(id);
      return action === 'save' ? files.savePdf(doc) : files.previewPdf(doc);
    });
    this.guarded(ipc, CHANNELS.createBackup, 'backup', () => files.createBackup());
    this.guarded(ipc, CHANNELS.restoreBackup, 'restore', () => files.restoreBackup());
    this.guarded(ipc, CHANNELS.openDataFolder, 'openDataFolder', () => files.openDataFolder());
    this.guarded(ipc, CHANNELS.exportDiagnostics, 'exportDiagnostics', () => files.exportDiagnostics());
    this.guarded(ipc, CHANNELS.openLogFolder, 'openLogFolder', () => files.openLogFolder());
    this.guarded(ipc, CHANNELS.openGuide, 'openGuide', async (_e, language) => files.openGuide(GuideFiles.language(language)));   // anything but "en"/"af" is refused here, before any file is touched
  }

  /**
   * Registers one handler that first checks the sender, then runs the work, and turns any error into a safe result.
   * @param ipc the place to register on
   * @param channel the IPC channel name
   * @param label a short name for the log if the work fails
   * @param run the work to do for a trusted sender
   */
  private guarded(ipc: IpcLike, channel: string, label: string, run: (e: SenderEvent, ...a: any[]) => Promise<unknown>): void {
    ipc.handle(channel, async (event, ...args) => {
      if (!this.deps.guard.isTrusted(event)) {
        this.deps.logger.warn('rejected IPC from untrusted sender', { channel, url: event.senderFrame?.url ?? null });
        return DENIED;
      }
      try { return await run(event, ...args); } catch (e) { return this.deps.router.fail(e, label); }
    });
  }
}
