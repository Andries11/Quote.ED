// Ticket #561: the flood test of #509 timed out on the Windows release runner. The cost was not the file writes (1,000 appends take 7 ms) but the
// e-mail mask in LogRedactor: its pattern tried every start inside a long run of letters and backtracked from each, so the work grew with the
// square of the text length (1,000 lines of 30 x 250 characters took 1.1 s on Linux). The fix only changes WHERE the pattern may start; what it
// masks must not change (spec §8 and the #97 privacy rule: e-mail addresses never reach a log).
//   E1 e-mail addresses are still masked: alone, inside a sentence, after punctuation, with dots, plus signs, hyphens and sub-domains
//   E2 text that only looks similar is left alone (no @, or no domain dot)
//   E3 an address after a very long word-character run is still masked (the case that used to be slow)
import { describe, expect, it } from 'vitest';
import { redactText } from '../src/infra/LogRedactor';

describe('e-mail masking keeps working (#561)', () => {
  it('E1: addresses are masked wherever they sit', () => {
    expect(redactText('anna@example.com')).toBe('[email]');
    expect(redactText('mail anna.k+shop@mail.example.co.za now')).toBe('mail [email] now');
    expect(redactText('(a-b@x.io), c_d@y.org;')).toBe('([email]), [email];');
    expect(redactText('to:anna@example.com')).toBe('to:[email]');
  });
  it('E2: lookalikes without an @ or a domain dot are not masked', () => {
    expect(redactText('anna at example.com')).toBe('anna at example.com');
    expect(redactText('anna@localhost')).toBe('anna@localhost');
  });
  it('E3: an address after a long run of letters is masked, and the long run is kept up to the limit', () => {
    const run = 'z'.repeat(200);
    expect(redactText(`${run}@example.com done`)).toBe('[email] done');
    expect(redactText(`${run} bob@example.com`)).toBe(`${run} [email]`);
  });
});
