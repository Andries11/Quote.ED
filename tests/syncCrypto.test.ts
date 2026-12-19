// Ticket #383 / #384: the pairing code is the group's secret (no login exists, owner decision on #380: a code per shop). Sync traffic is
// encrypted and signed with a key made from it, so other PCs on the network can neither read nor change it.
//   K1  a new code is 12 characters from the unambiguous alphabet, written XXXX-XXXX-XXXX, and two codes differ
//   K2  a typed code is read kindly: lower case, spaces, missing dashes, O for 0, I or L for 1; anything else is refused
//   K3  the same code always gives the same 32-byte key, and another code another key
//   K4  a sealed message opens with the same key only; another key, a changed byte or a short message do not open
import { describe, expect, it } from 'vitest';
import { CODE_ALPHABET, keyFromCode, newPairingCode, normaliseCode, seal, unseal } from '../src/infra/SyncCrypto';

describe('pairing code and encryption (#383, #384)', () => {
  it('K1 a new code has 12 characters in three groups of four', () => {
    const a = newPairingCode(), b = newPairingCode();
    expect(a).toMatch(/^[0-9A-Z]{4}-[0-9A-Z]{4}-[0-9A-Z]{4}$/);
    for (const ch of a.replace(/-/g, '')) expect(CODE_ALPHABET).toContain(ch);
    expect(CODE_ALPHABET).not.toMatch(/[ILOU]/);
    expect(a).not.toBe(b);
  });
  it('K2 reads a code the way a person types it', () => {
    expect(normaliseCode('k7qm 3xrd 9pwa')).toBe('K7QM-3XRD-9PWA');
    expect(normaliseCode('K7QM3XRD9PWA')).toBe('K7QM-3XRD-9PWA');
    expect(normaliseCode('OOOO-IIII-LLLL')).toBe('0000-1111-1111');
    expect(normaliseCode('K7QM-3XRD-9PW')).toBeNull();
    expect(normaliseCode('K7QM-3XRD-9PWU')).toBeNull();
    expect(normaliseCode('')).toBeNull();
  });
  it('K3 one code, one key', async () => {
    const k1 = await keyFromCode('K7QM-3XRD-9PWA'), k2 = await keyFromCode('K7QM-3XRD-9PWA'), other = await keyFromCode('K7QM-3XRD-9PWB');
    expect(k1.length).toBe(32);
    expect(k1.equals(k2)).toBe(true);
    expect(k1.equals(other)).toBe(false);
  });
  it('K4 only the group key opens a message, and a changed message does not open', async () => {
    const key = await keyFromCode('K7QM-3XRD-9PWA'), other = await keyFromCode('K7QM-3XRD-9PWB');
    const msg = seal(key, { op: 'summary', n: 1 });
    expect(unseal(key, msg)).toEqual({ op: 'summary', n: 1 });
    expect(unseal(other, msg)).toBeUndefined();
    const changed = Buffer.from(msg); changed[14] ^= 1;
    expect(unseal(key, changed)).toBeUndefined();
    expect(unseal(key, Buffer.alloc(10))).toBeUndefined();
    expect(seal(key, 1).equals(seal(key, 1)), 'a fresh nonce every time').toBe(false);
  });
});
