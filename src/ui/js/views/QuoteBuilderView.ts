import { View, AppContext } from '../core/View.js';
import { unsavedQuotes } from '../core/UnsavedQuotes.js';
import { withoutEmptyLines, worthSaving } from '../core/DraftCheck.js';
import { AutoSave, SaveQueue } from './quote-builder/AutoSave.js';
import { DraftPrompt } from './quote-builder/DraftPrompt.js';
import { h, debounce, todayIso } from '../core/dom.js';
import { Modal } from '../core/Modal.js';
import { lockForEdit, makeReadOnly, type EditHold } from '../core/EditLock.js';
import { CustomerField } from './quote-builder/CustomerField.js';
import { ItemRows } from './quote-builder/ItemRows.js';
import { TotalsPanel } from './quote-builder/TotalsPanel.js';
import { UnitDropdowns } from './quote-builder/UnitDropdowns.js';
import type { QuoteInputDto } from '../core/Services.js';
import type { Product, Quote, Settings } from '../types.js';

/**
 * The screen where a quote is made or a draft is edited. It builds the page, puts the pieces together (customer, item lines, units, totals),
 * collects everything into one quote for saving, and runs the buttons: Save draft, Preview PDF, Download PDF and Issue quote.
 * All state lives in the page and the pieces, so adding a customer in a dialog or a failed save never loses what was typed.
 * Totals always come from the quote service; an unsaved quote is remembered while the user visits other screens.
 */
export class QuoteBuilderView extends View {
  readonly title: string;
  private quoteId: number | null;
  private settings!: Settings; private products: Product[] = [];
  private hold: EditHold | null = null;   // the claim on this quote while it is open, so no other PC edits it too (#546)
  /** True once the quote was issued, or the user chose to carry on with another draft: leaving must then not save this form (#242). */
  private finished = false;
  private readonly autoSave = new AutoSave(() => !this.finished && !this.amending && this.dirty && !this.prompt.pending && this.worth(), () => this.save(true)); // quiet save after a pause in typing (#393)
  private readonly saves = new SaveQueue(); private amending = false; private dirty = false;   // amending: an In production quote is being edited (#378), saved only by Save changes; dirty: changed since last saved
  private readonly prompt = new DraftPrompt(() => this.attempt(() => this.s.quotes.search('', 'DRAFT')), id => { this.finished = true; unsavedQuotes.drop('new'); this.ctx.router.go(`/quotes/${id}/edit`); });
  private customerField!: CustomerField;
  private itemRows!: ItemRows;
  private readonly totals = new TotalsPanel();
  private readonly f: Record<string, HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement> = {};
  private readonly recalc = debounce(() => void this.updateTotals(), 250);
  private readonly units = new UnitDropdowns(() => this.products.map(p => p.unitLabel), () => this.recalc(), m => this.ctx.notify.error(m));

  /**
   * @param ctx the application services, notifier and router
   * @param quoteId the id of the draft to edit, or null to make a new quote
   */
  constructor(ctx: AppContext, quoteId: number | null = null) {
    super(ctx);
    this.quoteId = quoteId;
    this.title = quoteId ? 'Edit quote' : 'New quote';
  }

  /**
   * Loads what the form needs (settings, products, customers and the draft being edited) and builds the page.
   * Only a draft, To do or In production quote can be edited; any other is refused and the user is sent to the quote.
   * @param root the element to build the page in
   */
  async render(root: HTMLElement): Promise<void> {
    if (this.quoteId) { const q = await this.attempt(() => this.s.quotes.get(this.quoteId!)); this.hold = await lockForEdit(this.ctx, 'quote', this.quoteId, q?.quoteNumber ?? 'This quote', () => { this.finished = true; makeReadOnly(root); }); }   // then the quote is loaded below, fresh from the other PCs (#546)
    const [settings, products, listed, existing, productionUnits] = await Promise.all([
      this.s.settings.load(), this.s.products.search(''), this.s.customers.search('', true), this.quoteId ? this.s.quotes.get(this.quoteId) : Promise.resolve(null), this.s.productionUnits.list()]);
    this.settings = settings; this.products = products; this.amending = existing?.status === 'IN_PRODUCTION' || existing?.status === 'ACCEPTED';
    if (existing && existing.status !== 'DRAFT' && !this.amending) { this.hold?.release(); this.ctx.notify.error('Only draft quotes, quotes in To do, or quotes in production, can be edited.'); this.ctx.router.go(`/quotes/${existing.id}`); return; }
    // The customer list stops at 500 (#316): a draft's own customer past it is read by id and added, so the draft never shows blank and
    // leaving the screen can never save it without its customer (the same loss #52 fixed for inactive customers).
    const ownId = existing?.customerId ?? null;
    const own = ownId != null && !listed.some(c => c.id === ownId) ? await this.attempt(() => this.s.customers.get(ownId)) : undefined;
    const customers = own ? [...listed, own] : listed;
    // New quotes offer active customers only. A draft also keeps ITS customer even if that customer was deactivated since (#52),
    // otherwise the select would show blank and saving would silently wipe the customer from the quote.
    this.customerField = new CustomerField(customers.filter(c => c.active || c.id === existing?.customerId), data => this.attempt(() => this.s.customers.create(data)), m => this.ctx.notify.success(m));
    this.customerField.fill(existing?.customerId ?? null); this.customerField.element.disabled = this.amending; // frozen on an issued quote (#378)
    this.itemRows = new ItemRows(() => this.products, this.units, () => productionUnits.map(u => u.name), {
      typed: () => this.recalc(), changed: () => { this.remember(); void this.updateTotals(); },
    });

    const date = todayIso(), q = existing;
    const field = (key: string, label: string, el: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement, wide = false) => {
      this.f[key] = el; el.id = `qb-${key}`;
      return h('div', { class: `field${wide ? ' field-wide' : ''}` }, h('label', { for: el.id }, label), el);
    };
    // The list is managed in Settings. A unit the draft already holds is kept as a choice, so opening an old draft never blanks it.
    const unitChoices = [...new Set([...productionUnits.map(u => u.name), ...(q?.productionUnit ? [q.productionUnit] : [])])];
    const input = (type: string, value: string, extra: Record<string, string> = {}) => h('input', { type, value, ...extra, oninput: this.recalc });

    root.append(
      h('header', { class: 'page-head' }, h('h1', {}, this.title), q ? h('span', { class: 'muted' }, q.quoteNumber) : null),
      h('section', { class: 'panel' }, h('div', { class: 'form-grid' },
        h('div', { class: 'field' }, h('label', { for: 'qb-customer' }, 'Customer *'), h('div', { class: 'inline' }, this.customerField.element, h('button', { class: 'btn btn-small', type: 'button', onclick: () => this.customerField.openNewDialog() }, '+ New'))),
        field('subject', 'Subject', input('text', q?.subject ?? '', { placeholder: 'e.g. Saddle bags for the spring range' })),
        field('quoteDate', 'Quote date', input('date', q?.quoteDate ?? date)),
        field('expiryDate', 'Valid until (optional)', input('date', q ? (q.expiryDate ?? '') : this.defaultExpiry(date))),
        field('productionValue', 'Expected production time *', input('number', q?.productionValue ?? '14', { placeholder: 'e.g. 14', min: '1', step: '1' })),
        field('productionUnit', 'Production unit *', this.selectField([['', 'Choose unit…'], ...unitChoices.map((n): [string, string] => [n, n])], q ? q.productionUnit : 'days')),
        field('deliveryMethod', 'Delivery', this.selectField([['', q ? 'Collection' : "Customer's default"], ['COLLECTION', 'Collection'], ['COURIER', 'Deliver by courier (customer shipping address)']], q?.deliveryMethod ?? '')))),
      h('section', { class: 'panel' }, h('h2', {}, 'Items'),
        h('datalist', { id: 'product-list' }, ...this.products.map(p => h('option', { value: p.name }))),
        h('div', { class: 'item-head' }, h('span', {}, 'Item'), h('span', {}, 'Description'), h('span', {}, 'Qty'), h('span', {}, 'Unit'), h('span', {}, 'Price per unit'), h('span', { class: 'num' }, 'Amount'), h('span', {})),
        this.itemRows.host, h('button', { class: 'btn btn-small', type: 'button', onclick: () => this.itemRows.add() }, '+ Add item')),
      h('section', { class: 'panel' }, h('div', { class: 'form-grid' },
        field('discountType', 'Discount', this.selectField([['NONE', 'No discount'], ['FIXED', 'Fixed amount'], ['PERCENT', 'Percentage']], q?.discountType ?? 'NONE')),
        field('discountValue', 'Discount value', input('number', q && q.discountType !== 'NONE' ? q.discountValue : '0', { step: '0.01', min: '0' })),
        field('notes', 'Notes', h('textarea', { rows: 3 }, q ? q.notes : settings.defaultNotes), true),
        field('terms', 'Terms & conditions', h('textarea', { rows: 4 }, q ? q.terms : settings.defaultTerms), true)),
        this.totals.host),
      h('div', { class: 'actions sticky' },
        h('button', { class: 'btn', onclick: () => void this.save() }, this.amending ? 'Save changes' : 'Save draft'),
        h('button', { class: 'btn', onclick: () => void this.pdf('preview') }, 'Preview PDF'),
        h('button', { class: 'btn', onclick: () => void this.pdf('save') }, 'Download PDF'),
        this.amending ? null : h('button', { class: 'btn btn-primary', onclick: () => void this.issue() }, 'Issue quote')),
    );
    this.f.discountType.addEventListener('change', this.recalc); if (q && q.items.length) for (const it of q.items) this.itemRows.add(it);
    else this.itemRows.add();
    const kept = unsavedQuotes.get(this.key);
    if (kept) { this.restore(kept); this.ctx.notify.success('Your unsaved quote was restored.'); }
    root.addEventListener('input', () => this.remember());   // remember every edit, so leaving this screen does not lose the quote (#46)
    root.addEventListener('change', () => this.remember());
    this.customerField.element.addEventListener('change', () => { if (!this.quoteId) void this.prompt.check(this.customerField.value, this.customerField.element.selectedOptions[0]?.textContent?.split(' — ')[0] ?? 'This customer'); });
    void this.updateTotals();
    if (this.hold?.viewOnly) { this.finished = true; makeReadOnly(root); }   // View only (#546): nothing can be typed or saved, and leaving saves nothing
  }

  /**
   * The name under which this quote is remembered while unsaved.
   * @returns "new" for a new quote, or "edit:" followed by the draft's id
   */
  private get key(): string { return this.quoteId ? `edit:${this.quoteId}` : 'new'; }

  /** Remembers the quote as it is now, so it can be restored if the user visits another screen and comes back (#46). */
  private remember(): void { this.dirty = true; unsavedQuotes.set(this.key, this.collect()); this.autoSave.touch(); }

  /** @returns true when the form holds enough to keep as a draft: a client and a subject, or a priced item (#393) */
  private worth(): boolean { const c = this.collect(); return worthSaving(c.items, c.customerId, c.subject); }

  /**
   * Runs when the user leaves this screen: a quote that has been started is saved as a Draft, so it shows in the Quotes list
   * and "New quote" opens blank next time (#242). A form with no complete item is simply forgotten.
   */
  override async leave(): Promise<void> {
    this.hold?.release();
    if (this.finished || !this.dirty || this.amending) return; // an amended quote is saved only when the user presses Save changes (#378)
    this.autoSave.stop();
    if (this.worth()) await this.save();
    else if (!this.quoteId) unsavedQuotes.drop('new');
  }

  /**
   * Puts a remembered quote back into the form.
   * @param d the quote as it was remembered
   */
  private restore(d: QuoteInputDto): void {
    const set = (k: string, v: string) => { this.f[k].value = v; };
    set('subject', d.subject ?? ''); set('quoteDate', d.quoteDate); set('expiryDate', d.expiryDate ?? '');
    set('productionValue', d.productionValue ?? ''); set('productionUnit', d.productionUnit ?? ''); set('deliveryMethod', d.deliveryMethod ?? '');
    set('discountType', d.discountType); set('discountValue', d.discountValue ?? '0'); set('notes', d.notes ?? ''); set('terms', d.terms ?? '');
    this.customerField.select(d.customerId);
    this.itemRows.replaceAll(d.items.map(i => ({ productNameSnapshot: i.name, descriptionSnapshot: i.description, unitLabelSnapshot: i.unitLabel, quantity: i.quantity, unitPrice: i.unitPrice, productionValue: i.productionValue, productionUnit: i.productionUnit })));
  }

  /**
   * Builds a drop-down box from a list of choices.
   * @param options the choices as [value, label] pairs
   * @param value the value to show as chosen
   * @returns the select element
   */
  private selectField(options: [string, string][], value: string): HTMLSelectElement {
    return h('select', {}, ...options.map(([v, l]) => h('option', { value: v, selected: v === value }, l)));
  }

  /**
   * Works out the default "valid until" date from the settings.
   * @param from the quote date, as YYYY-MM-DD
   * @returns the date the quote is valid until as YYYY-MM-DD, or an empty text when the settings say quotes never expire
   */
  private defaultExpiry(from: string): string {
    if (!this.settings.defaultExpiryDays) return '';
    const d = new Date(from + 'T00:00:00'); d.setDate(d.getDate() + this.settings.defaultExpiryDays);
    return todayIso(d);
  }

  /**
   * Reads everything on the form into one quote, as the service expects it.
   * @returns the quote: customer, dates, subject, production time, discount, notes, terms and the item lines
   */
  private collect(): QuoteInputDto {
    const v = (k: string) => this.f[k].value;
    return {
      customerId: this.customerField.value, quoteDate: v('quoteDate'), expiryDate: v('expiryDate') || null, subject: v('subject'),
      productionValue: v('productionValue'), productionUnit: v('productionUnit'), deliveryMethod: v('deliveryMethod'), discountType: v('discountType'), discountValue: v('discountValue') || '0', notes: v('notes'), terms: v('terms'),
      items: this.itemRows.toInput(),
    };
  }

  /** Asks the quote service for the totals of the lines typed so far and shows them (or a hint if they cannot be worked out). */
  private async updateTotals(): Promise<void> {
    const dto = this.collect();
    this.totals.clear();
    try {
      const t = await this.s.quotes.calculate({ items: dto.items.filter(i => i.name.trim() && i.unitPrice !== ''), discountType: dto.discountType, discountValue: dto.discountValue });
      const cur = this.settings.currencyCode;
      this.itemRows.showLineTotals(t.lineTotals, cur);
      this.totals.show(t, cur);
    } catch (e) {
      this.totals.showError(e instanceof Error ? e.message : 'Check the values entered.');
    }
  }

  /**
   * Saves the quote as a draft (creating it the first time, updating it after that). A draft needs no items yet (#393).
   * Lines nobody typed in (such as the one "+ Add item" makes) are left out, so they do not stop the save (#336).
   * @param silent true for an automatic save: no success message and no error message (#393)
   * @returns the saved quote, or nothing if saving failed (the user was told why, unless silent)
   */
  private async save(silent = false): Promise<Quote | undefined> {
    const dto = { ...this.collect(), items: withoutEmptyLines(this.itemRows.toInput()) };
    const run = () => this.quoteId ? (this.amending ? this.s.quotes.amend(this.quoteId, dto) : this.s.quotes.update(this.quoteId, dto)) : this.s.quotes.create(dto);
    const saved = await this.saves.run(() => (silent ? run().catch(() => undefined) : this.attempt(run))); // a silent save never shows errors: the quote may simply be unfinished
    if (saved) {
      if (!this.quoteId && location.hash === '#/quotes/new') history.replaceState(null, '', `#/quotes/${saved.id}/edit`); // still on this screen: its address becomes the draft's (not when leaving saved it, #341)
      unsavedQuotes.drop('new', `edit:${saved.id}`); // the saved draft is now the truth (#46)
      this.dirty = false;
      this.quoteId = saved.id;
      if (!silent) this.ctx.notify.success(this.amending ? `${saved.quoteNumber} changes saved.` : `Draft ${saved.quoteNumber} saved.`);
    }
    return saved;
  }

  /**
   * Saves the draft, then opens the quote as a PDF or saves it as a PDF file. The service refuses a quote without a customer.
   * @param action "preview" to look at it, "save" to write a PDF file
   */
  private async pdf(action: 'preview' | 'save'): Promise<void> {
    const saved = await this.save();
    if (!saved) return;
    const out = await this.attempt(() => this.s.api.pdf('quote', saved.id, action));
    if (out && action === 'save') this.ctx.notify.success(`PDF saved to ${out}`);
  }

  /** Saves the draft, checks the customer and production time are filled in, asks the user to confirm, then issues (locks) the quote. */
  private async issue(): Promise<void> {
    const saved = await this.save();
    if (!saved) return;
    // Same rule the service enforces (#51), checked first so the user sees what is missing before any confirm window.
    const missing = [
      this.customerField.value === null ? 'Customer' : null,
      this.f.productionValue.value.trim() ? null : 'Expected production time', this.f.productionUnit.value.trim() ? null : 'Production unit',
    ].filter(Boolean);
    if (missing.length) { this.ctx.notify.error(`Fill in before issuing the quote: ${missing.join(', ')}.`); return; }
    if (!await Modal.confirm('Issue this quote?', 'Once issued, the prices and customer details are locked and the quote can no longer be edited.', 'Issue quote')) return;
    const q = await this.attempt(() => this.s.quotes.issue(saved.id));
    if (q) { this.finished = true; unsavedQuotes.drop('new', `edit:${q.id}`); this.ctx.notify.success(`${q.quoteNumber} issued.`); this.ctx.router.go(`/quotes/${q.id}`); }
  }
}
