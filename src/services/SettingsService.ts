import { existsSync, statSync } from 'node:fs';
import { extname } from 'node:path';
import { SettingsRepository } from '../repositories/SettingsRepository';
import { ValidationError } from '../domain/errors';
import { Validators } from './Validators';
import { ACCOUNT_TYPES, type SellerSettings } from '../domain/types';
import { AddressRules } from './AddressRules';
import { isInsideFolder } from '../infra/insideFolder';

const LOGO_EXTENSIONS = ['.png', '.jpg', '.jpeg'];

/** The business details (name, address, banking, logo, defaults) printed on documents and used for new quotes. */
export class SettingsService {
  /**
   * @param repo where the settings are stored
   * @param logosFolder the app's own logos folder: "Choose logo" copies the picked file there, and no other logo path is accepted (#320)
   * @param locked says whether this PC may not change the shared business settings because the main PC of its sync group decides them (#458); the logo stays free
   */
  constructor(private readonly repo: SettingsRepository, private readonly logosFolder: string, private readonly locked: () => boolean = () => false) {}

  /** @returns the saved settings */
  load(): SellerSettings { return this.repo.get(); }

  /**
   * Saves the settings after trimming and checking them (account type, account number, branch code, currency, expiry days and logo).
   * @param input the settings as the screen sent them
   * @returns the settings as saved
   * @throws ValidationError naming the field that is not valid, or saying the main PC decides them when this PC may not change them (#458)
   */
  update(input: SellerSettings): SellerSettings {
    if (this.locked()) this.assertSharedUnchanged(input);
    const s: SellerSettings = {
      ...input,
      businessName: input.businessName.trim(),
      email: Validators.email(input.email),
      logoPath: input.logoPath.trim(),
      collectionAddress: (input.collectionAddress ?? '').trim(),
      ...AddressRules.clean(input, 'address'),
      bankName: (input.bankName ?? '').trim(), bankAccountOwner: (input.bankAccountOwner ?? '').trim(),
      bankAccountNumber: (input.bankAccountNumber ?? '').replace(/\s+/g, ''), bankAccountType: (input.bankAccountType ?? '').trim(), bankBranchCode: (input.bankBranchCode ?? '').replace(/\s+/g, ''),
      currencyCode: (input.currencyCode || 'ZAR').trim().toUpperCase(),
      defaultExpiryDays: Math.trunc(Number(input.defaultExpiryDays)),
    };
    if (s.bankAccountType && !(ACCOUNT_TYPES as readonly string[]).includes(s.bankAccountType)) throw new ValidationError('Choose an account type from the list.', 'bankAccountType');
    if (s.bankAccountNumber && !/^\d{4,20}$/.test(s.bankAccountNumber)) throw new ValidationError('Account number must be digits only (4 to 20).', 'bankAccountNumber');
    if (s.bankBranchCode && !/^\d{6}$/.test(s.bankBranchCode)) throw new ValidationError('Branch code must be 6 digits.', 'bankBranchCode');
    if (!/^[A-Z]{3}$/.test(s.currencyCode)) throw new ValidationError('Currency code must be three letters, e.g. ZAR.', 'currencyCode');
    if (!(s.defaultExpiryDays >= 0 && s.defaultExpiryDays <= 365)) throw new ValidationError('Default expiry must be 0 to 365 days.', 'defaultExpiryDays');
    // Checked on the path text BEFORE any file-system call, so a network path never makes Windows reach out (#320).
    if (s.logoPath && !isInsideFolder(s.logoPath, this.logosFolder)) {
      throw new ValidationError('This logo is not in the app\'s own logo folder (for example after restoring a backup from another computer). Choose it again with "Choose logo…", or remove it.', 'logoPath');
    }
    if (s.logoPath) this.assertLogo(s.logoPath);
    this.repo.update(s);
    return this.repo.get();
  }

  /**
   * On a PC that joined a sync group the shared business settings come from the main PC; only the logo (each PC's own file) may differ.
   * @param input the settings as the screen sent them
   * @throws ValidationError when any shared value differs from what is saved
   */
  private assertSharedUnchanged(input: SellerSettings): void {
    const saved = this.repo.get() as unknown as Record<string, unknown>;
    const sent = input as unknown as Record<string, unknown>;
    for (const key of Object.keys(saved)) {
      if (key === 'id' || key === 'logoPath' || key === 'syncUpdatedAt') continue;
      if (String(sent[key] ?? '') !== String(saved[key] ?? '')) throw new ValidationError('These settings are set on the main PC (the one where sync was started). Change them there; they reach this PC by themselves.', key);
    }
  }

  /**
   * Checks a logo file: it must exist, be a PNG or JPEG and be smaller than 5 MB. Never throws.
   * @param path the logo file, or '' for none
   * @returns an error message, or null if the path is a usable logo (or empty)
   */
  validateLogoPath(path: string): string | null {
    if (!path) return null;
    try {
      if (!existsSync(path) || !statSync(path).isFile()) return 'Logo file was not found.';
      if (!LOGO_EXTENSIONS.includes(extname(path).toLowerCase())) return 'Logo must be a PNG or JPEG image.';
      if (statSync(path).size > 5 * 1024 * 1024) return 'Logo must be smaller than 5 MB.';
      return null;
    } catch { return 'Logo file could not be read.'; }
  }

  /**
   * @param path the logo file
   * @throws ValidationError when the logo cannot be used
   */
  private assertLogo(path: string): void {
    const err = this.validateLogoPath(path);
    if (err) throw new ValidationError(err, 'logoPath');
  }
}
