import type { FieldDef } from './FormBuilder.js';
import { PROVINCE_CHOICES } from './BusinessLists.js';

/**
 * The form fields of one structured address: Street, Suburb, City, Province (a list), Postal code, then the old free-text box
 * (tickets #238 and #253). The old text keeps printing only while the structured fields are empty.
 * @param prefix the start of the field names: "address", "billing" or "shipping"
 * @param oldKey the name of the old free-text field, for example "billingAddress"
 * @param oldLabel the label of the old free-text box
 * @returns the field definitions, in order
 */
export function addressFields(prefix: string, oldKey: string, oldLabel: string): FieldDef[] {
  return [
    { key: `${prefix}Street`, label: 'Street' }, { key: `${prefix}Suburb`, label: 'Suburb' }, { key: `${prefix}City`, label: 'City' },
    { key: `${prefix}Province`, label: 'Province', type: 'select', options: PROVINCE_CHOICES, placeholder: 'Choose province…' },
    { key: `${prefix}PostalCode`, label: 'Postal code (4 digits)', placeholder: '0699' },
    { key: oldKey, label: oldLabel, type: 'textarea', wide: true },
  ];
}
