import type { Services } from './Services.js';
import type { Notifier } from './Notifier.js';
import type { Router } from './Router.js';
import { UiError } from './ApiClient.js';

export interface AppContext { services: Services; notify: Notifier; router: Router }

/** Base class for every screen. Subclasses implement render(); errors from actions are shown, never thrown to the console. */
export abstract class View {
  constructor(protected readonly ctx: AppContext) {}
  abstract readonly title: string;
  abstract render(root: HTMLElement): Promise<void> | void;
  /** Called just before the user moves to another screen, while this screen is still showing (for example to save a quote being typed). */
  leave?(): Promise<void> | void;

  protected get s(): Services { return this.ctx.services; }

  /** Runs a user action; shows friendly errors as toasts. Returns undefined on failure. */
  protected async attempt<T>(action: () => Promise<T>): Promise<T | undefined> {
    try { return await action(); }
    catch (e) {
      this.ctx.notify.error(e instanceof UiError ? e.message : 'Something went wrong. Your data is safe.');
      return undefined;
    }
  }
}
