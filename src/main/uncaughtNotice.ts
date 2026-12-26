import { unexpectedProblemMessage } from './startupMessage';

/** What the handler needs from the app. Kept as plain functions so the rules can be tested without Electron. */
export interface UncaughtDeps {
  /** writes the error to the log */
  log: (e: unknown) => void;
  /** writes the buffered log lines to disk now */
  flush: () => void;
  /** shows the plain-language dialog and resolves with the number of the button pressed (see `unexpectedProblemMessage`) */
  ask: () => Promise<number>;
  /** closes the app */
  quit: () => void;
}

/**
 * Builds the handler for an uncaught exception (ticket #267): the error is logged and flushed, then the user is told once in plain words and
 * chooses to keep working or to close Quote.ED. Later errors in the same run are only logged, so the user is never buried in dialogs. The
 * handler never throws: a failing logger or dialog must not make the problem worse, and then the app simply carries on as it did before.
 * @param deps what the handler logs, shows and closes with
 * @returns the function to give to `process.on('uncaughtException', ...)`
 */
export function makeUncaughtHandler(deps: UncaughtDeps): (e: unknown) => void {
  let told = false;
  return (e: unknown): void => {
    try { deps.log(e); deps.flush(); } catch { /* logging must never crash the app */ }
    if (told) return;
    told = true;
    void deps.ask().then(pressed => { if (pressed === unexpectedProblemMessage().buttons.length - 1) deps.quit(); }).catch(() => undefined);
  };
}
