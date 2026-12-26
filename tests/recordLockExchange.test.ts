// Ticket #546, the two new questions in SyncExchange (claim, release) and how a PC that does not know them behaves.
//   X1  (1)  a claim question is granted when the record is free, and the record is then held for the asking PC
//   X2  (3)  a claim question for a record another PC holds is refused and names that PC
//   X3  (13) a PC on an older version answers "bad question": the asking side reports "unreachable" (editing allowed), never throws
//   X4       a malformed claim question is refused and holds nothing
//   X5       a release question frees the record
import { describe, expect, it } from 'vitest';
import { RecordClaims } from '../src/services/RecordClaims';
import { SyncExchange } from '../src/services/SyncExchange';
import { LATEST_SCHEMA_VERSION } from '../src/infra/migrations';
import { memoryApp } from './helpers';

const A = { pc: 'aaaaaaaaaaaaaaaa', name: 'Shop PC', at: 1000 };
const B = { pc: 'bbbbbbbbbbbbbbbb', name: 'Laptop', at: 1000 };

/** One PC's exchange with its own claims table, asked as over the wire (JSON only). */
function pc() {
  const app = memoryApp();
  const claims = new RecordClaims();
  const ex = new SyncExchange(app.repositories.sync, LATEST_SCHEMA_VERSION, '0.8.0', Date.now, () => false, null, claims);
  return { ex, claims, via: async (q: object) => JSON.parse(JSON.stringify(ex.answer(q))) };
}
const asker = () => new SyncExchange(memoryApp().repositories.sync, LATEST_SCHEMA_VERSION, '0.8.0');

describe('X1 a free record is granted (spec 1)', () => {
  it('grants and holds it for the asking PC', async () => {
    const answering = pc();
    expect(await asker().claimFrom(answering.via, 'customer:j', A)).toEqual({ outcome: 'ok' });
    expect(answering.claims.holder('customer:j')?.name).toBe('Shop PC');
  });
});

describe('X2 a held record is refused and the holder named (spec 3)', () => {
  it('refuses with the holder\'s PC name', async () => {
    const answering = pc();
    await asker().claimFrom(answering.via, 'customer:j', A);
    expect(await asker().claimFrom(answering.via, 'customer:j', { ...B, at: 1000 + 60_000 })).toEqual({ outcome: 'denied', holder: 'Shop PC' });
  });
});

describe('X3 an older PC that does not know the question (spec 13)', () => {
  it('is reported unreachable, with no crash', async () => {
    const older = async (q: object) => ({ c: (q as { c: string }).c, error: 'bad question' });
    expect(await asker().claimFrom(older, 'customer:j', A)).toEqual({ outcome: 'unreachable' });
    await expect(asker().releaseFrom(older, 'customer:j', A.pc)).resolves.toBeUndefined();
  });
  it('is reported unreachable when the link fails', async () => {
    const down = async () => { throw new Error('connect ECONNREFUSED'); };
    expect(await asker().claimFrom(down, 'customer:j', A)).toEqual({ outcome: 'unreachable' });
  });
});

describe('X4 malformed claim questions hold nothing', () => {
  it('refuses a bad pc id, a missing key and a non-number time', () => {
    const answering = pc();
    for (const bad of [{ key: 'k', pc: 'nope', name: 'x', at: 1 }, { pc: A.pc, name: 'x', at: 1 }, { key: 'k', pc: A.pc, name: 'x', at: 'soon' }, { key: 'k'.repeat(500), pc: A.pc, name: 'x', at: 1 }]) {
      const a = answering.ex.answer({ op: 'claim', c: 't', schema: LATEST_SCHEMA_VERSION, ...bad }) as { error?: string };
      expect(a.error).toBe('bad question');
    }
    expect(answering.claims.size).toBe(0);
  });
});

describe('X5 release frees the record (spec 8)', () => {
  it('the release question frees it for another PC', async () => {
    const answering = pc();
    await asker().claimFrom(answering.via, 'customer:j', A);
    await asker().releaseFrom(answering.via, 'customer:j', A.pc);
    expect(await asker().claimFrom(answering.via, 'customer:j', B)).toEqual({ outcome: 'ok' });
  });
});
