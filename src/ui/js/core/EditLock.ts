import type { AppContext } from './View.js';
import type { LockAnswer } from '../types.js';
import { LeaseKeeper } from './LeaseKeeper.js';
import { Modal } from './Modal.js';
import { h } from './dom.js';

/** The claim on one record while its edit screen is open (#546). */
export interface EditHold {
  /** true when the user chose View only: nothing may be written */
  viewOnly: boolean;
  /** frees the claim at once (also stops renewing); calling it again does nothing */
  release: () => void;
}

/**
 * Asks the main process for a claim, treating a failed call as "free": the lock is a help, and a broken call must never stop the user working.
 * @param ctx the application services
 * @param what which call to make
 * @param kind the kind of record
 * @param id the record's id
 * @returns the answer
 */
async function call(ctx: AppContext, what: 'acquire' | 'renew', kind: string, id: number): Promise<LockAnswer> {
  try { return await ctx.services.locks[what](kind, id); } catch { return { status: 'granted', note: null }; }
}

/**
 * Shows "<name> is being edited on PC <holder>. Try again later" with exactly two buttons (#546, spec 3): there is no way to edit anyway.
 * @param label what the record is called, such as the customer's name
 * @param holder the name of the PC that is editing it
 * @returns 'again' to ask once more, 'view' for View only (also when the dialog is closed with Esc)
 */
function busyDialog(label: string, holder: string): Promise<'again' | 'view'> {
  return new Promise(resolve => {
    const m = Modal.open('Being edited on another PC', h('p', {}, `${label} is being edited on PC ${holder}. Try again later.`), [
      { label: 'Try again', primary: true, onClick: () => resolve('again') },
      { label: 'View only', onClick: () => resolve('view') },
    ]);
    m.onClose = () => resolve('view');   // the first answer wins
  });
}

/**
 * Makes everything on a screen read-only: every field is disabled, and so is every button except those marked `data-readonly-ok` (such as Preview PDF).
 * @param root the screen or dialog
 */
export function makeReadOnly(root: HTMLElement): void {
  for (const el of Array.from(root.querySelectorAll<HTMLElement>('input, select, textarea, button'))) if (!el.hasAttribute('data-readonly-ok')) (el as HTMLInputElement).disabled = true;
}

/**
 * Called when a screen opens a record for editing (#546): claims it over the sync link, so two PCs never edit one record at once. When another PC
 * has it, asks Try again or View only. While the screen stays open the claim is renewed every 30 s, and released after 10 minutes without typing or
 * clicking, and as soon as the screen closes.
 * @param ctx the application services and notifier
 * @param kind the kind of record (customer, product, material, quote, invoice, production_unit, material_unit)
 * @param id the record's id on this PC
 * @param label what the record is called, for the message
 * @param onLost called when the claim was lost while the screen was open, so the screen can turn read-only
 * @returns the hold on the record; `viewOnly` is true when the user chose View only
 */
export async function lockForEdit(ctx: AppContext, kind: string, id: number, label: string, onLost: () => void = () => undefined): Promise<EditHold> {
  let answer = await call(ctx, 'acquire', kind, id);
  while (answer.status === 'busy') {
    if (await busyDialog(label, answer.holder) === 'view') return { viewOnly: true, release: () => undefined };
    answer = await call(ctx, 'acquire', kind, id);
  }
  if (answer.note) ctx.notify.success(answer.note);
  let held = true, over = false;
  const lost = (holder: string): void => { held = false; keeper.stop(); void ctx.services.locks.release(kind, id).catch(() => undefined); ctx.notify.error(`${label} is now being edited on PC ${holder}. Your screen is view only.`); onLost(); };
  const keeper = new LeaseKeeper({
    renew: () => { void call(ctx, 'renew', kind, id).then(a => { if (!over && held && a.status === 'busy') lost(a.holder); }); },
    idle: () => { held = false; void ctx.services.locks.release(kind, id).catch(() => undefined); ctx.notify.success(`${label} was released after 10 minutes without activity. It is claimed again when you carry on.`); },
    resume: () => { void call(ctx, 'acquire', kind, id).then(a => { if (over) return; if (a.status === 'busy') lost(a.holder); else held = true; }); },
  });
  const touch = (): void => keeper.activity();
  const events = ['keydown', 'mousedown', 'input'] as const;
  for (const e of events) document.addEventListener(e, touch, true);
  keeper.start();
  return { viewOnly: false, release: () => {
    if (over) return;
    over = true; keeper.stop();
    for (const e of events) document.removeEventListener(e, touch, true);
    if (held) void ctx.services.locks.release(kind, id).catch(() => undefined);
  } };
}
