import { BrowserWindow } from 'electron';

/** Opens a PDF for the user and says how it went; the same shape as electron's shell.openPath (an empty text means it worked). */
export interface PdfViewer {
  /**
   * Shows a PDF file in a window.
   * @param file the PDF file
   * @param title the name shown in the window's title bar
   * @returns an empty text when the PDF is showing, otherwise why it could not be shown
   */
  open(file: string, title: string): Promise<string>;
  /** Closes the window of an earlier preview, so the file it showed can be written again. */
  release(): void;
}

/**
 * Quote.ED's own PDF viewer window (ticket #570, owner decision: no other PDF program is needed on the PC). It uses the PDF viewer built into
 * Electron, which has zoom, print and save buttons, and shows one local file at a time: the preview folder file or a user guide.
 * The window is locked down like the main window: sandboxed, no Node, no script bridge to the app, no new windows, no navigation away from its file.
 */
export class PdfPreviewWindow implements PdfViewer {
  private win: BrowserWindow | null = null;

  /**
   * @param parent the main window the preview belongs to (it closes with it); null when there is none
   */
  constructor(private readonly parent: () => BrowserWindow | null) {}

  /**
   * Shows a PDF file in a window of its own, replacing an earlier preview.
   * @param file the PDF file (a local path)
   * @param title the name shown in the window's title bar
   * @returns an empty text when it is showing, otherwise a short reason
   */
  async open(file: string, title: string): Promise<string> {
    this.release();
    const parent = this.parent() ?? undefined;
    const win = new BrowserWindow({
      width: 900, height: 1000, minWidth: 500, minHeight: 500, title: `${title} (Quote.ED)`, autoHideMenuBar: true, show: false, ...(parent ? { parent } : {}),
      webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false },
    });
    this.win = win;
    win.setMenu(null);
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    let loaded = false;
    win.webContents.on('will-navigate', e => { if (loaded) e.preventDefault(); });   // the PDF itself is the only page; its own viewer frames are not top-level navigations
    win.webContents.on('before-input-event', (e, input) => { if (input.type === 'keyDown' && input.key === 'Escape') { e.preventDefault(); win.close(); } });
    win.on('page-title-updated', e => e.preventDefault());
    win.on('closed', () => { if (this.win === win) this.win = null; });
    try {
      await win.loadFile(file);
      loaded = true;
      if (!win.isDestroyed()) win.show();
      return '';
    } catch {
      if (!win.isDestroyed()) win.destroy();
      return 'The PDF could not be shown.';
    }
  }

  /** Closes the preview window if one is open. */
  release(): void {
    const win = this.win;
    this.win = null;
    if (win && !win.isDestroyed()) win.destroy();
  }
}
