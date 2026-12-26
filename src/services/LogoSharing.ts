import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, win32 } from 'node:path';
import type { SettingsRepository } from '../repositories/SettingsRepository';
import { isInsideFolder } from '../infra/insideFolder';

/** The names "Choose logo" gives a PC's copy of the logo: "logo" plus the picked PNG or JPEG file's extension (FileActions.pickLogo). */
export const STORED_LOGOS = ['logo.png', 'logo.jpg', 'logo.jpeg'];

/** The largest logo file, as in Settings ("Logo must be smaller than 5 MB"). */
const MAX_LOGO_BYTES = 5 * 1024 * 1024;

/** One logo as it travels between PCs: its stored name, a fingerprint of its bytes and the bytes in base64. */
export interface LogoOffer { name: string; hash: string; data: string }

/** What the PC that is asked answers about its logo: it has none, the asker already has this one, or here it is. */
export type LogoAnswer = { none: true } | { same: true } | LogoOffer;

/**
 * Shares the logo FILE between the PCs of a sync group (#475): the main PC offers its logo, the other PCs keep their own copy in their own
 * logos folder (#320) and never read a path another PC sent. The file is only written when it is a PNG or JPEG of at most 5 MB with a name
 * "Choose logo" gives and its bytes match the fingerprint that came with it.
 */
export class LogoSharing {
  /**
   * @param settings where the business settings (and so this PC's logo path) are stored
   * @param folder this PC's own logos folder
   */
  constructor(private readonly settings: SettingsRepository, private readonly folder: string) {}

  /**
   * @returns this PC's logo file path when the settings point at a real file inside its own logos folder with a stored name, otherwise null
   */
  private current(): string | null {
    const path = this.settings.get().logoPath;
    if (!path || !isInsideFolder(path, this.folder) || !STORED_LOGOS.includes(win32.basename(path)) || !existsSync(path)) return null;
    try { return statSync(path).isFile() && statSync(path).size <= MAX_LOGO_BYTES ? path : null; } catch { return null; }
  }

  /**
   * @returns the fingerprint of this PC's logo, or '' when it has none
   */
  hash(): string {
    const path = this.current();
    return path ? createHash('sha256').update(readFileSync(path)).digest('hex') : '';
  }

  /**
   * Answers "what is your logo?" for another PC.
   * @param have the fingerprint of the logo the asking PC holds ('' for none)
   * @returns none, the same (nothing to send) or the logo itself
   */
  offer(have: string): LogoAnswer {
    const path = this.current();
    if (!path) return { none: true };
    const bytes = readFileSync(path), hash = createHash('sha256').update(bytes).digest('hex');
    return hash === have ? { same: true } : { name: win32.basename(path), hash, data: bytes.toString('base64') };
  }

  /**
   * Saves a logo another PC offered, if it passes every check, and points this PC's settings at it. Other stored logo files are removed so no
   * stale logo stays.
   * @param o what the other PC answered (any shape: it is checked here)
   * @returns true when the logo was saved, false when it was refused (nothing is written then)
   */
  accept(o: unknown): boolean {
    const r = (typeof o === 'object' && o !== null ? o : {}) as Record<string, unknown>;
    if (typeof r.name !== 'string' || !STORED_LOGOS.includes(r.name) || typeof r.data !== 'string' || typeof r.hash !== 'string') return false;
    if (r.data.length > Math.ceil(MAX_LOGO_BYTES / 3) * 4 + 4) return false;
    const bytes = Buffer.from(r.data, 'base64');
    const png = bytes.length > 8 && bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
    const jpg = bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
    if (bytes.length === 0 || bytes.length > MAX_LOGO_BYTES || !(r.name.endsWith('.png') ? png : jpg)) return false;
    if (createHash('sha256').update(bytes).digest('hex') !== r.hash) return false;
    mkdirSync(this.folder, { recursive: true });
    const target = join(this.folder, r.name);
    writeFileSync(`${target}.tmp`, bytes);
    renameSync(`${target}.tmp`, target);
    for (const other of STORED_LOGOS) if (other !== r.name) rmSync(join(this.folder, other), { force: true });
    this.settings.setLogoPath(target);
    return true;
  }
}
