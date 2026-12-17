// Ticket #262. Requirement: the SYSTEM section of the diagnostics bundle must not leak a user-profile path (e.g. from an error message),
// and the header must not promise more than the masking delivers.
import { describe, it, expect } from 'vitest';
import { DiagnosticsService } from '../src/infra/DiagnosticsService';
import type { Logger } from '../src/infra/Logger';

const logger = { flush() {}, files: () => [] as string[] } as unknown as Logger;

describe('262 diagnostics bundle SYSTEM section is masked', () => {
  it('hides a profile path inside a system-facts error message', () => {
    const facts = () => ({ diskFreeBytes: 'unavailable: ENOENT statfs C:\\Users\\Jane Doe\\AppData\\Roaming\\app', rowCounts: { quotes: 3 } });
    const text = new DiagnosticsService(logger, facts).buildBundle();
    expect(text).not.toContain('Jane Doe');
    expect(text).not.toContain('C:\\\\Users');
  });
  it('keeps plain numbers such as disk bytes readable', () => {
    const text = new DiagnosticsService(logger, () => ({ diskFreeBytes: 123456789, os: 'win32 10.0.19045 x64' })).buildBundle();
    expect(text).toContain('123456789');
    expect(text).toContain('win32 10.0.19045 x64');
  });
  it('header does not claim the file is guaranteed free of customer details', () => {
    const text = new DiagnosticsService(logger).buildBundle();
    expect(text).not.toMatch(/no customer details/i);
    expect(text).toMatch(/personal details are masked/i);
  });
});
