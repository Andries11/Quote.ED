import { h } from '../core/dom.js';
import { Modal } from '../core/Modal.js';
import type { Services } from '../core/Services.js';
import type { DuplicateCustomer, DuplicateGroup } from '../types.js';

/** What the dialog needs from the app: the services, error reporting, the success message and a way to refresh the customer list. */
export interface DuplicatesDeps {
  services: Services;
  attempt: <R>(fn: () => Promise<R>) => Promise<R | undefined>;
  success: (message: string) => void;
  changed: () => Promise<void>;
}

/**
 * The review list of duplicate customers (#483): customers with the same cell and email are the same person.
 * Nothing merges until the owner picks the customer to keep in a group and confirms.
 */
export class DuplicatesDialog {
  /**
   * Opens the review list.
   * @param deps the services and helpers
   * @returns nothing; resolves once the dialog is open
   */
  static async open(deps: DuplicatesDeps): Promise<void> {
    const body = h('div', { class: 'duplicates' });
    Modal.open('Duplicate customers', body, [{ label: 'Close', primary: true, onClick: () => undefined }], true);
    await DuplicatesDialog.fill(body, deps);
  }

  /**
   * (Re)loads the groups into the dialog.
   * @param body the dialog body to fill
   * @param deps the services and helpers
   * @returns resolves when the list is shown
   */
  private static async fill(body: HTMLElement, deps: DuplicatesDeps): Promise<void> {
    const groups = await deps.attempt(() => deps.services.customers.duplicateGroups());
    body.replaceChildren();
    if (!groups) return;
    if (groups.length === 0) { body.append(h('p', { class: 'muted', 'data-empty': 'duplicates' }, 'No duplicates found. Customers count as the same person when the cell number and the email are the same.')); return; }
    body.append(h('p', { class: 'muted' }, 'These customers have the same cell number and the same email, so they look like the same person. Pick the one to keep in each group and press Merge. Nothing changes until you confirm.'));
    groups.forEach((g, i) => body.append(DuplicatesDialog.groupCard(g, i, body, deps)));
  }

  /**
   * One group: its customers with a "keep this one" choice, and the Merge button.
   * @param g the group
   * @param index the group's position, to name its radio buttons
   * @param body the dialog body, refreshed after a merge
   * @param deps the services and helpers
   * @returns the group's card
   */
  private static groupCard(g: DuplicateGroup, index: number, body: HTMLElement, deps: DuplicatesDeps): HTMLElement {
    const radios = g.customers.map((c, i) => h('input', { type: 'radio', name: `keep-${index}`, value: String(c.id), ...(i === 0 ? { checked: true } : {}) }) as HTMLInputElement);
    const rows = g.customers.map((c, i) => h('li', { 'data-customer': c.name }, h('label', {}, radios[i], ' ', h('strong', {}, c.name), c.companyName ? ` (${c.companyName})` : '', ' ',
      h('span', { class: 'muted' }, `${c.phone}, ${c.email}. ${DuplicatesDialog.address(c)}${c.quoteCount} quote${c.quoteCount === 1 ? '' : 's'}, ${c.invoiceCount} invoice${c.invoiceCount === 1 ? '' : 's'}.`))));
    const merge = h('button', { class: 'btn btn-small', type: 'button', onclick: () => DuplicatesDialog.confirm(g, radios, body, deps) }, 'Merge this group');
    return h('section', { class: 'duplicate-group' }, h('ul', { class: 'history-list' }, ...rows), merge);
  }

  /**
   * A short line of the customer's billing address, to help choose which record to keep.
   * @param c the customer
   * @returns the address followed by ". ", or '' when there is none
   */
  private static address(c: DuplicateCustomer): string {
    const text = [c.billingStreet, c.billingSuburb, c.billingCity].filter(Boolean).join(', ') || c.billingAddress.replace(/\s*\n\s*/g, ', ').trim();
    return text ? `${text}. ` : 'No billing address. ';
  }

  /**
   * Asks the owner to confirm, then merges the group into the chosen customer.
   * @param g the group
   * @param radios the keep choices, in the group's order
   * @param body the dialog body, refreshed after the merge
   * @param deps the services and helpers
   */
  private static confirm(g: DuplicateGroup, radios: HTMLInputElement[], body: HTMLElement, deps: DuplicatesDeps): void {
    const keep = g.customers[Math.max(0, radios.findIndex(r => r.checked))]!;
    const others = g.customers.filter(c => c.id !== keep.id);
    const text = h('div', {}, h('p', {}, `Merge ${others.map(c => c.name).join(', ')} into ${keep.name}?`),
      h('p', { class: 'muted' }, 'Their quotes and invoices move to the customer you keep, and those documents then show that customer\'s details. The others are deactivated, not deleted (you can still see them under "Show inactive").'));
    Modal.open('Merge customers', text, [
      { label: 'Cancel', onClick: () => undefined },
      { label: 'Merge', primary: true, onClick: async () => {
        const done = await deps.attempt(() => deps.services.customers.merge(keep.id, others.map(c => c.id)));
        if (done) deps.success(`Merged into ${keep.name}.`);
        await deps.changed();
        await DuplicatesDialog.fill(body, deps);
      } },
    ]);
  }
}
