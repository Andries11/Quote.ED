import type { AppContext } from './View.js';

/** Screens that only show data, so they can be redrawn safely when another PC's changes arrive (#384). */
const LISTS = /^\/(dashboard|quotes|jobs|invoices|finance|customers|products|materials|quotes\/\d+|invoices\/\d+)?$/;

/**
 * Redraws the screen when sync copied in changes from another PC (#384): it asks for the sync status every 5 seconds and, when new records
 * arrived, redraws a list or detail screen once nobody is typing and no dialog is open. Editing screens (a quote being built, Settings) are
 * never redrawn; they show the new data the next time they open.
 */
export class SyncWatch {
  private seen: number | null = null;
  private pending = false;

  /**
   * @param ctx the app's services
   * @param redraw redraws the current screen
   */
  constructor(private readonly ctx: AppContext, private readonly redraw: () => void) {}

  /** Starts watching for the rest of the session. */
  start(): void { window.setInterval(() => void this.check(), 5000); }

  /**
   * One check: notes new arrivals, then redraws when the screen allows it.
   * @returns when done
   */
  private async check(): Promise<void> {
    try {
      const n = (await this.ctx.services.sync.status()).received;
      if (this.seen !== null && n !== this.seen) this.pending = true;
      this.seen = n;
    } catch { return; }
    if (this.pending && this.quiet()) { this.pending = false; this.redraw(); }
  }

  /**
   * @returns true when the screen is a list or detail screen, no dialog is open and no field has the cursor
   */
  private quiet(): boolean {
    const path = location.hash.replace(/^#/, '') || '/dashboard';
    const typing = document.activeElement?.matches('input, textarea, select') ?? false;
    return LISTS.test(path) && !document.querySelector('.overlay') && !typing;
  }
}
