import { View } from '../core/View.js';
import { h } from '../core/dom.js';
import { FieldDef, FormBuilder } from '../core/FormBuilder.js';
import { UpdatesPanel } from './UpdatesPanel.js';
import { DiagnosticsPanel } from './DiagnosticsPanel.js';
import { ProductionUnitsPanel } from './ProductionUnitsPanel.js';
import type { Settings } from '../types.js';
import { PROVINCE_CHOICES, ACCOUNT_TYPE_CHOICES } from '../core/BusinessLists.js';

const FIELDS: FieldDef[] = [
  { key: 'businessName', label: 'Business name', required: true }, { key: 'contactName', label: 'Contact name' },
  { key: 'phone', label: 'Phone' }, { key: 'email', label: 'Email', type: 'email' },
  { key: 'salesPerson', label: 'Sales person (shown on documents)' }, { key: 'currencyCode', label: 'Currency code', placeholder: 'ZAR' },
  { key: 'addressStreet', label: 'Street' }, { key: 'addressSuburb', label: 'Suburb' }, { key: 'addressCity', label: 'City' },
  { key: 'addressProvince', label: 'Province', type: 'select', options: PROVINCE_CHOICES, placeholder: 'Choose province…' },
  { key: 'addressPostalCode', label: 'Postal code (4 digits)', placeholder: '0699' },
  { key: 'address', label: 'Old address text (prints only while the address fields above are empty)', type: 'textarea', wide: true },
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

  async render(root: HTMLElement): Promise<void> {
    const settings = await this.attempt(() => this.s.settings.load());
    if (!settings) return;
    let logoPath = settings.logoPath;
    const form = new FormBuilder(FIELDS, settings as unknown as Record<string, unknown>);
    const logoLabel = h('span', { class: 'muted' }, logoPath || 'No logo chosen');
    root.append(
      h('header', { class: 'page-head' }, h('h1', {}, 'Business settings')),
      h('p', { class: 'muted' }, 'These details appear on every quote and invoice PDF.'),
      form.element,
      h('div', { class: 'logo-row' }, h('button', { class: 'btn', type: 'button', onclick: async () => {
        const p = await this.attempt(() => this.s.api.pickLogo());
        if (p) { logoPath = p; logoLabel.textContent = p; }
      } }, 'Choose logo…'), h('button', { class: 'btn btn-small', type: 'button', onclick: () => { logoPath = ''; logoLabel.textContent = 'No logo chosen'; } }, 'Remove'), logoLabel),
      new ProductionUnitsPanel(this.ctx).render(),
      new UpdatesPanel(this.ctx).render(),
      new DiagnosticsPanel(this.ctx).render(),
      h('div', { class: 'actions' }, h('button', { class: 'btn btn-primary', type: 'button', onclick: async () => {
        const saved = await this.attempt(() => this.s.settings.update({ ...form.read<Record<string, string>>(), defaultExpiryDays: Number(form.read<Record<string, string>>().defaultExpiryDays), logoPath } as unknown as Settings));
        if (saved) this.ctx.notify.success('Settings saved.');
      } }, 'Save settings')),
    );
  }
}
