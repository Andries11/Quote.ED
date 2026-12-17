// Ticket #279. Requirement: masking a log line must stay cheap even with the term cap reached (10,000 distinct names), because it runs on every log call.
import { describe, it, expect } from 'vitest';
import { SensitiveTerms, NAME_MASK } from '../src/infra/SensitiveTerms';

describe('279 masking cost at the term cap', () => {
  const names = Array.from({ length: 10_000 }, (_, i) => [`Firstname${i.toString(36)}x Surname${(i * 7).toString(36)}y`]);
  const line = 'quote saved for a customer, 3 items, total R1,250.00, delivery by courier, no problems at all while saving it now';

  it('masks a line in well under 10 ms on average (old code: about 30 ms)', () => {
    const t = new SensitiveTerms(() => names);
    t.mask(line);                                   // first call builds the pattern; not timed
    const start = performance.now();
    for (let i = 0; i < 200; i++) t.mask(line);
    const perLine = (performance.now() - start) / 200;
    expect(perLine).toBeLessThan(10);               // generous bound: ~3x slower machines still pass the fixed code
  });

  it('still masks a known full name inside a line at the cap', () => {
    const t = new SensitiveTerms(() => names);
    expect(t.mask('saved for Firstname5x  SURNAMEzy today')).toBe(`saved for ${NAME_MASK} today`);
  });
});
