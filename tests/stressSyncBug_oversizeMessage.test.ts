// Sweep (Maeve) BUG (low): sync stalls when 200 records exceed 16 MB (records are counted, not measured; notes/terms have no length limit). Requirement: docs/SYNC.md Exchange: "answers may be up to 16 MB" and "200 records per message". A shop that keeps long notes on its quotes must still be able to
// sync: one message of 200 records must never be too large for the link, or sync would fail for ever and the PCs would never agree.
import { describe, expect, it } from 'vitest';
import { MAX_MESSAGE } from '../src/infra/LanLink';
import { seedQuote } from './helpers';
import { pc, via } from './stressSyncKit';

describe('message size (docs/SYNC.md Exchange)', () => {
  it('SB1 200 quotes of 60 lines each with 60 KB notes and terms still fit one answer of at most 16 MB', async () => {
    const a = pc('A');
    const s = seedQuote(a.app);
    const items = Array.from({ length: 60 }, () => ({ productId: s.product.id, quantity: '1' }));
    const note = 'n'.repeat(60_000);
    for (let i = 0; i < 199; i++) a.app.quoteService.createDraft({ customerId: s.customer.id, quoteDate: '2026-03-01', discountType: 'NONE', items, notes: note, terms: note });
    const ids = a.repo.versions(a.repo.kind('quote')!).rows.map(r => r[0]).slice(0, 200);
    const ans = JSON.stringify(await via(a)({ op: 'records', kind: 'quote', ids, c: 'x', schema: (await import('../src/infra/migrations.js')).LATEST_SCHEMA_VERSION }));
    expect(ids).toHaveLength(200);
    expect(ans.length, 'bytes in one answer').toBeLessThan(MAX_MESSAGE);
  }, 60000);
});
