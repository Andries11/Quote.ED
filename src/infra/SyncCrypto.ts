import { createCipheriv, createDecipheriv, randomBytes, randomInt, scrypt } from 'node:crypto';

/** Letters and digits of a pairing code (Crockford's base 32: no I, L, O or U, so nothing reads as another character). */
export const CODE_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
/** Fixed salt: every PC must turn the same code into the same key. The code itself (60 random bits) is the secret. */
const SALT = 'Quote.ED sync v1';

/**
 * @param s twelve code characters
 * @returns them written as XXXX-XXXX-XXXX
 */
const grouped = (s: string): string => `${s.slice(0, 4)}-${s.slice(4, 8)}-${s.slice(8)}`;

/**
 * Makes a new pairing code for a sync group (#384): twelve random characters, 60 bits.
 * @returns the code, for example "K7QM-3XRD-9PWA"
 */
export function newPairingCode(): string {
  let s = '';
  for (let i = 0; i < 12; i++) s += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
  return grouped(s);
}

/**
 * Reads a code as a person typed it: any case, spaces or dashes anywhere, O for 0, and I or L for 1.
 * @param text what was typed
 * @returns the code as XXXX-XXXX-XXXX, or null when it is not a valid code
 */
export function normaliseCode(text: string): string | null {
  const s = String(text).toUpperCase().replace(/[\s-]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
  return s.length === 12 && [...s].every(ch => CODE_ALPHABET.includes(ch)) ? grouped(s) : null;
}

/**
 * Turns a pairing code into the group's 32-byte key, slowly on purpose (scrypt), so guessing codes from captured traffic is impractical.
 * @param code a code as normaliseCode returns it
 * @returns the key
 */
export function keyFromCode(code: string): Promise<Buffer> {
  return new Promise((resolve, reject) => scrypt(code, SALT, 32, { N: 2 ** 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }, (e, key) => (e ? reject(e) : resolve(key))));
}

/**
 * Encrypts and signs a message for the group (AES-256-GCM with a fresh random nonce).
 * @param key the group's key
 * @param value any JSON value
 * @returns nonce (12 bytes), then the encrypted JSON, then the 16-byte tag
 */
export function seal(key: Buffer, value: unknown): Buffer {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', key, iv);
  const body = Buffer.concat([c.update(JSON.stringify(value), 'utf8'), c.final()]);
  return Buffer.concat([iv, body, c.getAuthTag()]);
}

/**
 * Opens a message sealed with `seal`. A message from another group, or one that was changed on the way, does not open.
 * @param key the group's key
 * @param data what arrived
 * @returns the JSON value, or undefined when the message does not open
 */
export function unseal(key: Buffer, data: Buffer): unknown {
  if (data.length < 28) return undefined;
  try {
    const d = createDecipheriv('aes-256-gcm', key, data.subarray(0, 12));
    d.setAuthTag(data.subarray(data.length - 16));
    return JSON.parse(Buffer.concat([d.update(data.subarray(12, data.length - 16)), d.final()]).toString('utf8'));
  } catch { return undefined; }
}
