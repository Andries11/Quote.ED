import { BaseRepository } from './BaseRepository';
import type { SellerSettings } from '../domain/types';

const COLUMNS: (keyof SellerSettings)[] = ['businessName', 'contactName', 'phone', 'email', 'address', 'logoPath', 'salesPerson', 'bankingDetails', 'defaultTerms', 'defaultNotes', 'currencyCode', 'defaultExpiryDays', 'defaultPaymentTerms', 'defaultDepositText', 'collectionAddress',
  'addressStreet', 'addressSuburb', 'addressCity', 'addressProvince', 'addressPostalCode', 'bankName', 'bankAccountOwner', 'bankAccountNumber', 'bankAccountType', 'bankBranchCode'];

export class SettingsRepository extends BaseRepository {
  get(): SellerSettings {
    return this.db.prepare('SELECT * FROM seller_settings WHERE id = 1').get() as SellerSettings;
  }
  update(s: SellerSettings): void {
    const set = COLUMNS.map(c => `${c} = @${c}`).join(', ');
    this.db.prepare(`UPDATE seller_settings SET ${set} WHERE id = 1`).run(s);
  }

  /**
   * Points the settings at this PC's own logo file without touching anything shared (the logo path is each PC's own, #475).
   * @param path the logo file, inside this PC's logos folder
   */
  setLogoPath(path: string): void {
    this.db.prepare('UPDATE seller_settings SET logoPath = ? WHERE id = 1').run(path);
  }
}
