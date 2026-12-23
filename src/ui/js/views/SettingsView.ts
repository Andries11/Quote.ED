import { View } from '../core/View.js';
import { h } from '../core/dom.js';
import { FieldDef, FormBuilder } from '../core/FormBuilder.js';
import { UpdatesPanel } from './UpdatesPanel.js';
import { SyncPanel } from './SyncPanel.js';
import { DiagnosticsPanel } from './DiagnosticsPanel.js';
import { ProductionUnitsPanel } from './ProductionUnitsPanel.js';
import { MaterialUnitsPanel } from './MaterialUnitsPanel.js';
import type { Settings } from '../types.js';
import { addressFields } from '../core/AddressFields.js';
import { ACCOUNT_TYPE_CHOICES } from '../core/BusinessLists.js';
import { AutoSave } from './quote-builder/AutoSave.js';

const FIELDS: FieldDef[] = [
  { key: 'businessName', label: 'Business name', required: true }, { key: 'contactName', label: 'Contact name' },
  { key: 'phone', label: 'Phone' }, { key: 'email', label: 'Email', type: 'email' },
  { key: 'salesPerson', label: 'Sales person (shown on documents)' }, { key: 'currencyCode', label: 'Currency code', placeholder: 'ZAR' },
  ...addressFields('address', 'address', 'Old address text (prints only while the address fields above are empty)'),
  { key: 'collectionAddress', label: 'Collection address (printed when a quote or invoice is for collection)', type: 'textarea', wide: true },
  { key: 'bankAccountOwner', label: 'Account owner' }, { key: 'bankName', label: 'Bank name' },
  { key: 'bankAccountNumber', label: 'Account number (digits only)' },
  { key: 'bankAccountType', label: 'Account type', type: 'select', options: ACCOUNT_TYPE_CHOICES, placeholder: 'Choose account type…' },
  { key: 'bankBranchCode', label: 'Branch code (6 digits)', placeholder: '123456' },
  { key: 'bankingDetails', label: 'Old banking text (prints only while the banking fields above are empty)', type: 'textarea', wide: true },
  { key: 'defaultTerms', label: 'Default terms & conditions', type: 'textarea', wide: true },
  { key: 'defaultNotes', label: 'Default notes', type: 'textarea', wide: true },
  { key: 'defaultDepositText', label: 'Deposit wording (optional)', type: 'textarea', wide: true },
  { key: 'defaultExpiryDays', label: 'Quote valid for (days, 0 = no expiry)', type: 'number' },
  { key: 'defaultPaymentTerms', label: 'Invoice payment terms', placeholder: 'Due on receipt / Net 30' },
];

export class SettingsView extends View {
  readonly title = 'Business settings';
  /** Quietly saves the form a moment after the user stops typing (#454); null until the screen is drawn. */
  private auto: AutoSave | null = null;
  /** True when the form has been changed since the last save, so leaving the screen can save it. */
  private dirty = false;
  /** Saves the form as it is now without any message; set while the screen is drawn. */
  private quietSave: (() => Promise<void>) | null = null;

  async render(root: HTMLElement): Promise<void> {
    const settings = await this.attempt(() => this.s.settings.load());
    if (!settings) return;
    let logoPath = settings.logoPath;
    const form = new FormBuilder(FIELDS, settings as unknown as Record<string, unknown>);
    // A PC that joined a sync group shows the main PC's business settings read-only; only the logo (its own file) can be changed here (#458).
    const locked = (await this.attempt(() => this.s.sync.status()))?.settingsLocked === true;
    if (locked) form.setDisabled(true);
    /** @returns the settings as the form holds them now */
    const collect = () => ({ ...form.read<Record<string, string>>(), defaultExpiryDays: Number(form.read<Record<string, string>>().defaultExpiryDays), logoPath }) as unknown as Settings;
    this.quietSave = async () => {
      if (!this.dirty) return;
      try { await this.s.settings.update(collect()); this.dirty = false; } catch { /* not valid yet: the Save settings button still tells the user why */ }
    };
    this.auto = new AutoSave(() => this.dirty, this.quietSave);
    const changed = () => { this.dirty = true; this.auto?.touch(); };
    form.element.addEventListener('input', changed);
    form.element.addEventListener('change', changed);
    // Settings that arrive by sync show here by themselves (#473): the boxes are filled in place, so the screen never goes blank,
    // and nothing is touched while the person has unsaved typing or the cursor is in a box.
    const timer = window.setInterval(() => {
      if (!form.element.isConnected) { window.clearInterval(timer); return; }
      if (this.dirty) return;
      void this.s.settings.load().then(fresh => { if (!this.dirty && form.element.isConnected) form.setValues(fresh as unknown as Record<string, unknown>, document.activeElement); }).catch(() => undefined);
    }, 3000);
    const logoLabel = h('span', { class: 'muted' }, logoPath || 'No logo chosen');
    root.append(
      h('header', { class: 'page-head' }, h('h1', {}, 'Business settings')),
      h('p', { class: 'muted' }, 'These details appear on every quote and invoice PDF.'),
      ...(locked ? [h('p', { id: 'settings-locked', class: 'warn' }, 'These settings are set on the main PC (the one where sync was started). Change them there; they reach this PC by themselves. The logo comes from the main PC too (the file is copied to this PC by itself).')] : []),
      form.element,
      h('div', { class: 'logo-row' }, ...(locked ? [] : [h('button', { class: 'btn', type: 'button', onclick: async () => {
        const p = await this.attempt(() => this.s.api.pickLogo());
        if (p) { logoPath = p; logoLabel.textContent = p; changed(); }
      } }, 'Choose logo…'), h('button', { class: 'btn btn-small', type: 'button', onclick: () => { logoPath = ''; logoLabel.textContent = 'No logo chosen'; changed(); } }, 'Remove')]), logoLabel),
      new ProductionUnitsPanel(this.ctx).render(),
      new MaterialUnitsPanel(this.ctx).render(),
      new SyncPanel(this.ctx).render(),
      new UpdatesPanel(this.ctx).render(),
      new DiagnosticsPanel(this.ctx).render(),
      ...(locked ? [] : [h('div', { class: 'actions' }, h('button', { class: 'btn btn-primary', type: 'button', onclick: async () => {
        const saved = await this.attempt(() => this.s.settings.update(collect()));
        if (saved) { this.dirty = false; this.ctx.notify.success('Settings saved.'); }
      } }, 'Save settings'))]),
    );
  }

  /** Runs when the user leaves this screen: edits made in the last moments are saved quietly, so nothing typed is lost (#454). */
  override async leave(): Promise<void> {
    this.auto?.stop();
    await this.quietSave?.();
  }
}
