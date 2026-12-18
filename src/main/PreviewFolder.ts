import { existsSync, lstatSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';

/** The only folder name this class will ever clear: a wrong path can never wipe something else. */
export const PREVIEW_FOLDER_NAME = 'quoteed-preview';

/**
 * The temporary folder where "Preview PDF" writes quotes and invoices before the system PDF viewer opens them. These files name customers and show
 * addresses, so the folder is emptied when the app starts and when it quits (ticket #149).
 */
export class PreviewFolder {
  /**
   * @param dir the preview folder; its last part must be exactly "quoteed-preview"
   * @param remove how one entry is deleted (replaceable in tests so a failing deletion can be simulated)
   * @throws Error when the folder has any other name (nothing is touched)
   */
  constructor(private readonly dir: string = join(tmpdir(), PREVIEW_FOLDER_NAME), private readonly remove: (path: string) => void = p => rmSync(p, { recursive: true, force: true })) {
    if (basename(dir) !== PREVIEW_FOLDER_NAME) throw new Error(`The preview folder must be named ${PREVIEW_FOLDER_NAME}.`);
  }

  /**
   * @returns true when the preview folder itself is a symbolic link or a Windows junction: it is then never listed, cleared or written into,
   *   because that would reach whatever it points at
   */
  private isLink(): boolean {
    try { return lstatSync(this.dir).isSymbolicLink(); } catch { return false; }
  }

  /**
   * @returns the folder's path, created if it does not exist yet
   * @throws Error when the folder is a link (previews are then not written, rather than written through the link)
   */
  get path(): string {
    if (this.isLink()) throw new Error('The preview folder is a link, so it is not used.');
    mkdirSync(this.dir, { recursive: true });
    return this.dir;
  }

  /**
   * Deletes everything inside the folder (files and sub-folders), never the folder's parent or siblings, and does nothing at all when the folder is a link.
   * A missing folder is fine. A file that cannot be deleted (a PDF viewer still has it open on Windows) is skipped, the others are still deleted, and the next
   * start tries again.
   */
  clear(): void {
    if (!existsSync(this.dir) || this.isLink()) return;
    let names: string[] = [];
    try { names = readdirSync(this.dir); } catch { return; }
    for (const name of names) { try { this.remove(join(this.dir, name)); } catch { /* still open: retried at the next start */ } }
  }
}
