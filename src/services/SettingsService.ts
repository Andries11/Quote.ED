import { existsSync, statSync } from 'node:fs';
import { extname } from 'node:path';
import { SettingsRepository } from '../repositories/SettingsRepository';
import { ValidationError } from '../domain/errors';
import { Validators } from './Validators';
import type { SellerSettings } from '../domain/types';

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
      currencyCode: (input.currencyCode || 'ZAR').trim().toUpperCase(),
      defaultExpiryDays: Math.trunc(Number(input.defaultExpiryDays)),
    };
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
