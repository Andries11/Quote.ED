import { existsSync, statSync } from 'node:fs';
import { extname } from 'node:path';
import { SettingsRepository } from '../repositories/SettingsRepository';
import { ValidationError } from '../domain/errors';
import { Validators } from './Validators';
import { ACCOUNT_TYPES, PROVINCES, type SellerSettings } from '../domain/types';

const LOGO_EXTENSIONS = ['.png', '.jpg', '.jpeg'];

export class SettingsService {
  constructor(private readonly repo: SettingsRepository) {}

  load(): SellerSettings { return this.repo.get(); }

  update(input: SellerSettings): SellerSettings {
    const s: SellerSettings = {
      ...input,
      businessName: input.businessName.trim(),
      email: Validators.email(input.email),
      logoPath: input.logoPath.trim(),
      collectionAddress: (input.collectionAddress ?? '').trim(),
      addressStreet: (input.addressStreet ?? '').trim(), addressSuburb: (input.addressSuburb ?? '').trim(), addressCity: (input.addressCity ?? '').trim(),
      addressProvince: (input.addressProvince ?? '').trim(), addressPostalCode: (input.addressPostalCode ?? '').trim(),
      bankName: (input.bankName ?? '').trim(), bankAccountOwner: (input.bankAccountOwner ?? '').trim(),
      bankAccountNumber: (input.bankAccountNumber ?? '').replace(/\s+/g, ''), bankAccountType: (input.bankAccountType ?? '').trim(), bankBranchCode: (input.bankBranchCode ?? '').replace(/\s+/g, ''),
      currencyCode: (input.currencyCode || 'ZAR').trim().toUpperCase(),
      defaultExpiryDays: Math.trunc(Number(input.defaultExpiryDays)),
    };
    if (s.addressProvince && !(PROVINCES as readonly string[]).includes(s.addressProvince)) throw new ValidationError('Choose a province from the list.', 'addressProvince');
    if (s.addressPostalCode && !/^\d{4}$/.test(s.addressPostalCode)) throw new ValidationError('Postal code must be 4 digits.', 'addressPostalCode');
    if (s.bankAccountType && !(ACCOUNT_TYPES as readonly string[]).includes(s.bankAccountType)) throw new ValidationError('Choose an account type from the list.', 'bankAccountType');
    if (s.bankAccountNumber && !/^\d{4,20}$/.test(s.bankAccountNumber)) throw new ValidationError('Account number must be digits only (4 to 20).', 'bankAccountNumber');
    if (s.bankBranchCode && !/^\d{6}$/.test(s.bankBranchCode)) throw new ValidationError('Branch code must be 6 digits.', 'bankBranchCode');
    if (!/^[A-Z]{3}$/.test(s.currencyCode)) throw new ValidationError('Currency code must be three letters, e.g. ZAR.', 'currencyCode');
    if (!(s.defaultExpiryDays >= 0 && s.defaultExpiryDays <= 365)) throw new ValidationError('Default expiry must be 0 to 365 days.', 'defaultExpiryDays');
    if (s.logoPath) this.assertLogo(s.logoPath);
    this.repo.update(s);
    return this.repo.get();
  }

  /** Returns an error message, or null if the path is a usable logo (or empty). Never throws. */
  validateLogoPath(path: string): string | null {
    if (!path) return null;
    try {
      if (!existsSync(path) || !statSync(path).isFile()) return 'Logo file was not found.';
      if (!LOGO_EXTENSIONS.includes(extname(path).toLowerCase())) return 'Logo must be a PNG or JPEG image.';
      if (statSync(path).size > 5 * 1024 * 1024) return 'Logo must be smaller than 5 MB.';
      return null;
    } catch { return 'Logo file could not be read.'; }
  }

  private assertLogo(path: string): void {
    const err = this.validateLogoPath(path);
    if (err) throw new ValidationError(err, 'logoPath');
  }
}
