import { h } from './dom.js';
import { Tracker } from './Tracker.js';
import type { AppContext, View } from './View.js';

type Factory = (ctx: AppContext, params: string[]) => View;
interface Route { pattern: RegExp; factory: Factory; nav: string }

/** Minimal hash router: '#/quotes/12/edit' -> a View instance. */
export class Router {
  private readonly routes: Route[] = [];
  private ctx!: AppContext;
  private token = 0;
  private current: View | null = null;
  constructor(private readonly outlet: HTMLElement, private readonly onNavigate: (navKey: string) => void) {}

  bind(ctx: AppContext): void { this.ctx = ctx; }
  add(path: string, nav: string, factory: Factory): this {
    this.routes.push({ pattern: new RegExp('^' + path.replace(/:\w+/g, '(\\d+)') + '$'), factory, nav });
    return this;
  }
  go(path: string): void { location.hash = '#' + path; }
  start(): void { window.addEventListener('hashchange', () => void this.resolve()); void this.resolve(); }
  /** Redraws the current screen with fresh data (after another PC's changes arrived, #384); not recorded as a navigation. */
  refresh(): void { void this.resolve(false); }

  /**
   * Each view renders into its own detached container that replaces the screen only if it is still the
   * latest navigation. A view that finishes late (or re-renders itself after navigating away) therefore
   * writes into a container nobody sees, instead of stacking on top of the new screen.
   */
  private async resolve(track = true): Promise<void> {
    const path = location.hash.replace(/^#/, '') || '/dashboard';
    for (const r of this.routes) {
      const m = r.pattern.exec(path);
      if (!m) continue;
      try { await this.current?.leave?.(); } catch (e) { console.error(e); }
      this.current = null;
      const token = ++this.token;
      const view = r.factory(this.ctx, m.slice(1));
      const container = h('div', { class: 'screen' });
      try { await view.render(container); } catch (e) { this.ctx.notify.error('This screen could not be loaded.'); console.error(e); Tracker.send('error', 'screen-load-failed', `${r.nav}: ${(e as Error)?.message ?? ''}`); }
      if (token !== this.token) return;
      this.outlet.replaceChildren(container);
      this.current = view;
      this.onNavigate(r.nav);
      if (!track) return;                // a redraw keeps the place on the screen and writes nothing to the log
      Tracker.send('nav', r.nav);
      document.title = `${view.title} · Quote.ED`;
      this.outlet.scrollTop = 0;
      this.outlet.focus();
      return;
    }
    this.go('/dashboard');
  }
}
