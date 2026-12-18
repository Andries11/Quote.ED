// Ticket #297: the fix for #278 was in the wiring (AppContainer gives SensitiveTerms one group of terms per customer). Requirement, from #278:
//   W1  through the real container, a surname shared by a person and their own company ("Anandi Richter" of "Richter Leather") is masked in the
//       log file even when another customer ("Pieter Richter") has the same surname. Two customers is below the "common word" limit of three.
import { describe, expect, it } from 'vitest';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Database } from '../src/infra/Database';
import { Logger } from '../src/infra/Logger';
import { AppContainer } from '../src/main/AppContainer';
import { customerInput } from './helpers';

describe('log masking wiring in AppContainer (#297, #278)', () => {
  it('W1: a surname shared by a person, their company and one other customer is masked in the log file', () => {
    const db = new Database(':memory:'); db.open();
    const setup = new AppContainer(db);
    setup.customerService.create(customerInput({ name: 'Anandi Richter', companyName: 'Richter Leather', email: 'anandi@example.com', phone: '082 555 0101' }));
    setup.customerService.create(customerInput({ name: 'Pieter Richter', companyName: '', email: 'pieter@example.com', phone: '082 555 0102' }));
    // A fresh logger wired by a fresh container reads the customer list at its first log line, after both customers exist.
    const file = join(mkdtempSync(join(tmpdir(), 'wiring-')), 'app.log');
    const logger = new Logger(file);
    new AppContainer(db, logger);
    logger.warn('Error for Richter on quote 5'); logger.flush();
    const text = readFileSync(file, 'utf8');
    expect(text).toContain('Error for [name] on quote 5');
    expect(text).not.toMatch(/richter/i);
  });
});
