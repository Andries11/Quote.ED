import { ForeignDatabaseError, NewerDatabaseError } from '../domain/errors';
import type { DataSet, Summary } from './dataFolder';

/** What the start-up error dialog says. Only a known, safe-to-show reason is spelled out; anything else stays in the log. */
export function startupFailureMessage(e: unknown): string {
  if (e instanceof NewerDatabaseError || e instanceof ForeignDatabaseError) return e.message;
  return 'The local database could not be opened. Your data has not been changed. See the log file in the application data folder.';
}

/**
 * What the dialog says when the previous run did not close properly (crash, power cut, forced close). Ticket #99.
 * @returns the dialog title and the plain-language message, which points to Settings > Diagnostics
 */
export function previousRunCrashedMessage(): { title: string; message: string; detail: string } {
  return {
    title: 'Quote.ED',
    message: 'The app did not close properly last time.',
    detail: 'Your quotes and customers are safe. If something went wrong, open Settings, then Diagnostics, and choose "Save diagnostics file", then send that file to your developer.',
  };
}

/**
 * The question asked when two sets of data hold records: the folder used since v0.5.0 and the one v0.4.0 and earlier used (#183).
 * Counts and dates only, never a name. The buttons line up with `answers`; the last one closes the app without choosing.
 * @param sets what each set holds
 * @returns the dialog title, message, detail, button labels, and the set each button opens (null = close without choosing)
 */
export function twoDataSetsQuestion(sets: { current: Summary; older: Summary }): { title: string; message: string; detail: string; buttons: string[]; answers: (DataSet | null)[] } {
  const n = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`;
  const line = (s: Summary) => `${n(s.customers, 'customer')}, ${n(s.quotes, 'quote')}, ${n(s.invoices, 'invoice')}, ${n(s.products, 'product')}, ${n(s.materials, 'material')}; last changed ${s.lastChanged}`;
  return {
    title: 'Quote.ED',
    message: 'Quote.ED found two sets of data on this computer. Which one should it open?',
    detail: `Data from before version 0.5.0: ${line(sets.older)}.\nData entered since version 0.5.0: ${line(sets.current)}.\n\n`
      + 'Nothing is deleted or merged: the other set stays on this computer, untouched. Quote.ED remembers your answer.',
    buttons: ['Open the data from before 0.5.0', 'Open the data since 0.5.0', 'Close Quote.ED'],
    answers: ['older', 'current', null],
  };
}

/**
 * What the dialog says when something unexpected goes wrong while the app is running (#267). Plain words only: no technical terms, and what is
 * safe is said first. The buttons line up with the numbers `makeUncaughtHandler` receives; the last one closes the app.
 * @returns the dialog title, message, detail and button labels
 */
export function unexpectedProblemMessage(): { title: string; message: string; detail: string; buttons: string[] } {
  return {
    title: 'Quote.ED',
    message: 'Quote.ED ran into an unexpected problem.',
    detail: 'Quotes, invoices and customers that were already saved are safe. If you were in the middle of something, check that it saved. '
      + 'If this keeps happening, close Quote.ED and open it again. If it still happens, open Settings, then Diagnostics, choose "Save diagnostics file" and send that file to your developer.',
    buttons: ['Keep working', 'Close Quote.ED'],
  };
}
