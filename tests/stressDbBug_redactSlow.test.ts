import { describe, it, expect } from 'vitest';
import { redactText } from '../src/infra/LogRedactor';
import { Logger } from '../src/infra/Logger';
import { join } from 'node:path';
import { tempDir } from './helpers';

// Umbrella #509. Requirement (Logger doc, docs/DIAGNOSTICS.md): "It must never crash or slow the app"; text is cut at 300 characters.
// Found: redactText() runs its e-mail pattern /[\w.+-]+@.../ over the WHOLE text before cutting it, and that pattern is quadratic on a long unbroken run of
// letters or digits (no spaces): 40,000 characters take about 1 second, 80,000 about 4 seconds, 5 MB would freeze the main process for hours.
// A long unbroken token can come from an error message (a base64 string, a data URL, a long file name list without spaces). Hand-worked limit: a 100,000
// character message must be handled well inside one second (it only has to keep 300 characters).
describe('masking a very long unbroken text stays fast (#509)', () => {
  it('redactText of 100,000 letters without spaces takes under one second and is cut to the limit', () => {
    const started = Date.now();
    const out = redactText('x'.repeat(100_000));
    expect(Date.now() - started).toBeLessThan(1000);
    expect(out.length).toBeLessThan(400);
  }, 60000);

  it('logging an error whose message is 100,000 digits returns in under one second', () => {
    const log = new Logger(join(tempDir(), 'app.log'));
    const started = Date.now();
    log.error('save failed', new Error('7'.repeat(100_000)));
    expect(Date.now() - started).toBeLessThan(1000);
  }, 60000);
});
