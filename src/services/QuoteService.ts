import { Database } from '../infra/Database';
import { AddressRules } from './AddressRules';
import { QuoteRepository, NewQuoteItem, type QuoteHeader } from '../repositories/QuoteRepository';
import { CustomerRepository } from '../repositories/CustomerRepository';
import { ProductRepository } from '../repositories/ProductRepository';
import { SettingsRepository } from '../repositories/SettingsRepository';
import { SequenceRepository } from '../repositories/SequenceRepository';
import { QuoteCalculator } from '../domain/QuoteCalculator';
import { StatusRules } from '../domain/StatusRules';
import { addDays, type Clock } from '../domain/Clock';
import { NotFoundError, ValidationError } from '../domain/errors';
import { Validators } from './Validators';
import { ProductionRules } from './ProductionRules';
import type { ProductionUnitRepository } from '../repositories/ProductionUnitRepository';
import type { CustomerSnapshot, DeliveryMethod, ItemInput, Quote, QuoteInput, QuoteStatus, Totals } from '../domain/types';

/** A quote line once blank fields are filled from its product, before it is priced. */
type ResolvedItem = {
  productId: number | null; name: string; description: string; unitLabel: string; quantity: string; unitPrice: string;
  productionValue: string; productionUnit: string; unitCost: string;
};

/** Quotes: drafts are worked out and saved, then issued (locked, with the customer and business details frozen), then accepted, made and completed. */
export class QuoteService {
  /**
   * @param database the connection, for all-or-nothing changes
   * @param quotes where quotes are stored
   * @param customers where customers are stored
   * @param products where products are stored (their current defaults fill blank fields)
   * @param settings the business details and defaults
   * @param sequences hands out quote numbers
   * @param calculator works out every amount
   * @param units the master list of production units
   * @param clock today's date, for the start of a job (replaceable in tests)
   */
  constructor(
    private readonly database: Database,
    private readonly quotes: QuoteRepository,
    private readonly customers: CustomerRepository,
    private readonly products: ProductRepository,
    private readonly settings: SettingsRepository,
    private readonly sequences: SequenceRepository,
    private readonly calculator: QuoteCalculator,
    private readonly units: ProductionUnitRepository,
    private readonly clock: Clock,
  ) {}

  /**
   * Live totals for the builder. The same code path is re-run on every save (NFR-04).
   * @param input the lines and the discount
   * @returns the line totals, subtotal, discount and final total
   */
  calculate(input: Pick<QuoteInput, 'items' | 'discountType' | 'discountValue'>): Totals {
    const items = this.resolveItems(input.items);
    return this.calculator.calculate(items, { type: input.discountType, value: input.discountValue ?? '0' });
  }

  /**
   * Saves a new draft quote with a new quote number. Empty notes, terms and expiry come from the settings.
   * @param input the quote as the screen sent it
   * @returns the new draft
   */
  createDraft(input: QuoteInput): Quote {
    const s = this.settings.get();
    const body = this.prepare(input, s.currencyCode, s.defaultNotes, s.defaultTerms, input.expiryDate === undefined ? this.defaultExpiry(input.quoteDate, s.defaultExpiryDays) : undefined, true);
    this.leaveDefaultsUnfrozen(body.header, s);
    const id = this.database.transaction(() => {
      const number = this.sequences.nextNumber('quote');
      return this.quotes.insert({ ...body.header, quoteNumber: number, status: 'DRAFT' }, body.items);
    });
    return this.get(id);
  }

  /**
   * Saves changes to a draft quote. Issued quotes are locked.
   * @param id the quote
   * @param input the quote as the screen sent it
   * @returns the quote after the change
   */
  updateDraft(id: number, input: QuoteInput): Quote {
    const existing = this.get(id);
    if (existing.status !== 'DRAFT') throw new ValidationError('Only draft quotes can be edited. Issued quotes are locked.');
    const body = this.prepare(input, existing.currencyCode, '', '', undefined, true);
    this.leaveDefaultsUnfrozen(body.header, this.settings.get());
    this.database.transaction(() => this.quotes.updateDraft(id, body.header, body.items));
    return this.get(id);
  }

  /**
   * Amends a quote that is In To do (Accepted) or In production (tickets #378, #402). The status, quote number, start day and the frozen customer and seller details stay as they are;
   * the customer cannot be changed. The promised date follows the new production time because it is worked out from the start day.
   * @param id the quote
   * @param input the quote as the screen sent it
   * @returns the quote after the change
   * @throws ValidationError when the quote is not in To do or In production
   */
  amendInProduction(id: number, input: QuoteInput): Quote {
    const existing = this.get(id);
    if (existing.status !== 'IN_PRODUCTION' && existing.status !== 'ACCEPTED') throw new ValidationError('Only a quote that is in To do or in production can be amended. Other issued quotes are locked.');
    const body = this.prepare({ ...input, customerId: existing.customerId }, existing.currencyCode, '', '', undefined);
    this.database.transaction(() => this.quotes.updateDraft(id, body.header, body.items));
    return this.get(id);
  }

  /**
   * Locks the commercial values and freezes customer + seller details (spec §3.2).
   * @param id the draft quote
   * @returns the issued quote
   * @throws ValidationError when something needed to issue is missing
   */
  issue(id: number): Quote {
    const q = this.get(id);
    if (q.status !== 'DRAFT') throw new ValidationError('Only a draft quote can be issued.');
    // Owner decision (#51): these are mandatory to ISSUE. A draft may still be saved without them.
    const missing = [
      q.customerId == null ? 'Customer' : null,
      q.productionValue.trim() ? null : 'Expected production time',
      q.productionUnit.trim() ? null : 'Production unit',
    ].filter((m): m is string => m !== null);
    if (missing.length) throw new ValidationError(`Fill in before issuing the quote: ${missing.join(', ')}.`, q.customerId == null ? 'customerId' : undefined);
    const customerId = q.customerId as number; // checked above: a missing customer is already in `missing`
    const customer = this.customers.get(customerId);
    if (!customer) throw new NotFoundError('Customer', customerId);
    if (q.items.length === 0) throw new ValidationError('Add at least one item before issuing the quote.');
    // Re-verify stored totals from the stored lines before locking.
    const t = this.calculator.calculate(q.items, { type: q.discountType, value: q.discountValue });
    if (t.finalTotal !== q.finalTotal || t.subtotal !== q.subtotal) throw new ValidationError("This quote's prices do not add up, so it was not issued. Open the draft, check the items and save it again.");
    if (q.deliveryMethod === 'COURIER' && !customer.shippingAddress.trim() && !AddressRules.has(customer, 'shipping')) throw new ValidationError('This quote is set to Deliver by courier, but the customer has no shipping address. Add one, or change the quote to Collection.');
    const snap: CustomerSnapshot = {
      name: customer.name, companyName: customer.companyName, phone: customer.phone, email: customer.email,
      billingAddress: customer.billingAddress, shippingAddress: customer.shippingAddress,
      deliveryMethod: q.deliveryMethod, ...AddressRules.clean(customer, 'billing'), ...AddressRules.clean(customer, 'shipping'),
    };
    this.database.transaction(() => {
      this.quotes.setSnapshots(id, snap, this.settings.get());
      this.quotes.setText(id, q.notes, q.terms); // freeze the text the draft showed on the day it is issued (#396)
      this.quotes.setStatus(id, 'ISSUED');
    });
    return this.get(id);
  }

  /**
   * Moves a quote to another status, if the status rules allow it. Moving it to In production records today as its start date.
   * @param id the quote
   * @param to the new status
   * @returns the quote after the change
   */
  changeStatus(id: number, to: QuoteStatus): Quote {
    if (to === 'ISSUED') return this.issue(id);
    if (to === 'INVOICED') throw new ValidationError('A quote becomes INVOICED only by converting it to an invoice.');
    const q = this.get(id);
    StatusRules.assertQuoteTransition(q.status, to);
    this.quotes.setStatus(id, to, to === 'IN_PRODUCTION' ? this.clock.today() : undefined);   // the day it is started is its start date (#199)
    return this.get(id);
  }

  /**
   * @param id the quote
   * @returns that quote
   * @throws NotFoundError when there is no such quote
   */
  get(id: number): Quote {
    const q = this.quotes.get(id);
    if (!q) throw new NotFoundError('Quote', id);
    return q.status === 'DRAFT' ? this.withCurrentDefaults(q) : q;
  }

  /**
   * A draft stores empty notes or terms when the text is still the default (ticket #396), so it follows later changes to the defaults.
   * Typed text that equals the default at save time is stored the same way. A draft whose text was cleared on purpose reads as the default too.
   * @param header the draft body about to be saved; its notes and terms are changed in place
   * @param settings the business settings holding the current defaults
   */
  private leaveDefaultsUnfrozen(header: { notes: string; terms: string }, settings: { defaultNotes: string; defaultTerms: string }): void {
    if (header.notes === settings.defaultNotes) header.notes = '';
    if (header.terms === settings.defaultTerms) header.terms = '';
  }

  /**
   * Fills a draft's untouched (empty) notes and terms with the current defaults.
   * @param q the draft as stored
   * @returns the draft as the screen and the PDF show it
   */
  private withCurrentDefaults(q: Quote): Quote {
    const s = this.settings.get();
    return { ...q, notes: q.notes || s.defaultNotes, terms: q.terms || s.defaultTerms };
  }

  /**
   * Finds quotes by what was typed in the search box, and optionally by status.
   * @param text what to look for ('' matches every quote)
   * @param status only quotes with this status, or all when left out
   * @returns the matching quotes, newest first, at most 500
   */
  search(text = '', status?: QuoteStatus): Quote[] { return this.quotes.search(text, status); }

  // ---- internals ----

  /**
   * @param quoteDate the quote date (YYYY-MM-DD)
   * @param days the default number of days a quote is valid (0 for no expiry)
   * @returns the expiry date, or null for none
   */
  private defaultExpiry(quoteDate: string, days: number): string | null {
    return days > 0 && /^\d{4}-\d{2}-\d{2}$/.test(quoteDate) ? addDays(quoteDate, days) : null;
  }

  /**
   * The delivery method a new quote starts with: the customer's saved default, or Collection when there is no customer yet.
   * @param customerId the quote's customer, or null
   * @returns the customer's default method
   */
  private customerDefaultMethod(customerId: number | null): DeliveryMethod {
    return (customerId != null ? this.customers.get(customerId)?.deliveryMethod : undefined) ?? 'COLLECTION';
  }

  /**
   * Validates input, fills product defaults, recomputes all money. Throws before anything is written.
   * @param input the quote as the screen sent it
   * @param currency the currency code to store
   * @param defaultNotes notes used when the input has none
   * @param defaultTerms terms used when the input has none
   * @param defaultExpiry expiry date to use when the input has none; undefined means validate the input's own date
   * @param allowNoItems true for a draft: a started quote with no items yet is kept (#393); issuing still needs an item
   * @returns the checked quote body with every money amount recomputed
   */
  private prepare(input: QuoteInput, currency: string, defaultNotes: string, defaultTerms: string, defaultExpiry: string | null | undefined, allowNoItems = false): { items: NewQuoteItem[]; header: Omit<QuoteHeader, 'quoteNumber' | 'status'> } {
    const quoteDate = Validators.date(input.quoteDate, 'Quote date');
    const expiry = defaultExpiry !== undefined ? defaultExpiry : (input.expiryDate ? Validators.date(input.expiryDate, 'Expiry date') : null);
    if (expiry && expiry < quoteDate) throw new ValidationError('Expiry date cannot be before the quote date.', 'expiryDate');
    if (input.customerId != null && !this.customers.get(input.customerId)) throw new NotFoundError('Customer', input.customerId);
    if (input.items.length === 0 && !allowNoItems) throw new ValidationError('Add at least one item.');

    const resolved = this.resolveItems(input.items);
    const totals = this.calculator.calculate(resolved, { type: input.discountType, value: input.discountValue ?? '0' });
    const items: NewQuoteItem[] = resolved.map((r, i) => ({
      position: i + 1, productId: r.productId, productNameSnapshot: r.name, descriptionSnapshot: r.description, unitLabelSnapshot: r.unitLabel,
      quantity: r.quantity, unitPrice: r.unitPrice, lineTotal: totals.lineTotals[i],
      productionValue: r.productionValue, productionUnit: r.productionUnit, unitCost: r.unitCost,
    }));
    return {
      items,
      header: {
        customerId: input.customerId, quoteDate, expiryDate: expiry, subject: (input.subject ?? '').trim(),
        productionValue: ProductionRules.time(input.productionValue), productionUnit: ProductionRules.unit(this.units, input.productionUnit),
        deliveryMethod: input.deliveryMethod === undefined || input.deliveryMethod === '' ? this.customerDefaultMethod(input.customerId) : Validators.deliveryMethod(input.deliveryMethod),
        discountType: input.discountType, discountValue: input.discountType === 'NONE' ? '0.00' : Validators.amount(input.discountValue, 'Discount'),
        discountAmount: totals.discountAmount, subtotal: totals.subtotal, finalTotal: totals.finalTotal, currencyCode: currency,
        notes: input.notes ?? defaultNotes, terms: input.terms ?? defaultTerms,
      },
    };
  }

  /**
   * The merchant's private production time of a line: what was typed, else the product's own time, else nothing (ticket #241).
   * It is for the merchant's tracking only and is never printed.
   * @param row the line as given
   * @param product the saved product of the line, if any
   * @returns the checked time and unit (both empty when there is none)
   */
  private lineTime(row: ItemInput, product: { defaultProductionValue: string; defaultProductionUnit: string } | null | undefined): { productionValue: string; productionUnit: string } {
    const typed = row.productionValue !== undefined || row.productionUnit !== undefined;
    const value = ProductionRules.time(typed ? row.productionValue : product?.defaultProductionValue);
    return { productionValue: value, productionUnit: value ? ProductionRules.unit(this.units, typed ? row.productionUnit : product?.defaultProductionUnit) : '' };
  }

  /**
   * Turns UI rows into priced lines. Blank fields fall back to the product's CURRENT defaults;
   * anything the user typed is a quote-specific override and never touches the product master.
   * @param rows the lines as the screen sent them
   * @returns the lines with names, prices and times filled in
   */
  private resolveItems(rows: ItemInput[]): ResolvedItem[] {
    return rows.map((row, i) => {
      const product = row.productId != null ? this.products.get(row.productId) : null;
      if (row.productId != null && !product) throw new NotFoundError('Product', row.productId);
      const name = (row.name ?? product?.name ?? '').trim();
      if (!name) throw new ValidationError(`Item ${i + 1} needs a name.`);
      const unitPrice = row.unitPrice ?? product?.defaultUnitPrice;
      if (unitPrice === undefined || unitPrice === '') throw new ValidationError(`Item ${i + 1} needs a unit price.`);
      return {
        productId: row.productId ?? null, name,
        description: (row.description ?? product?.description ?? '').trim(),
        unitLabel: (row.unitLabel ?? product?.unitLabel ?? 'each').trim(),
        quantity: String(row.quantity).trim(), unitPrice: String(unitPrice).trim(),
        ...this.lineTime(row, product), unitCost: product?.defaultUnitCost ?? '',
      };
    });
  }
}
