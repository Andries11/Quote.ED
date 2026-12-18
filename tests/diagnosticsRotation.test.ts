// Ticket #271. Requirement: the Diagnostics panel must not throw when a log file is rotated or deleted between listing and reading.
import { describe, it, expect } from 'vitest';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DiagnosticsService } from '../src/infra/DiagnosticsService';
import type { Logger } from '../src/infra/Logger';

describe('271 summary survives a log file that disappears', () => {
  it('counts only the files that still exist and does not throw', () => {
    const d = mkdtempSync(join(tmpdir(), 'diagrot-'));
    const real = join(d, 'app.log');
    const line = JSON.stringify({ t: '2026-01-01T00:00:00Z', level: 'ERROR', message: 'boom' }) + '\n';
    writeFileSync(real, line);
    const logger = { flush() {}, files: () => [real, join(d, 'app.1.log')] } as unknown as Logger;   // second file was rotated away
    const s = new DiagnosticsService(logger).summary();
    expect(s.errors).toBe(1);                       // by hand: one ERROR line in the one surviving file
    expect(s.bytes).toBe(Buffer.byteLength(line));  // size of that file only
    expect(s.files).toBe(1);
  });
});
