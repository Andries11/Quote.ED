import { UiError } from './UiError.js';

/** The one part of the app's Notifier that attempt() uses (kept this small so the helper can be tested without a screen). */
export interface ErrorNotice {
  /**
   * Shows an error notice.
   * @param message the text to show
   */
  error(message: string): void;
}

/**
 * Runs a user action and shows a failure as a notice instead of throwing: the one copy every screen and panel uses (#208).
 * A message from the app's own services is shown as it is; anything unexpected gets a calm general message.
 * @param notify where the notice is shown
 * @param action the action to run
 * @returns what the action returned, or undefined after showing the error
 */
export async function attempt<T>(notify: ErrorNotice, action: () => Promise<T>): Promise<T | undefined> {
  try { return await action(); }
  catch (e) {
    notify.error(e instanceof UiError ? e.message : 'Something went wrong. Your data is safe.');
    return undefined;
  }
}
