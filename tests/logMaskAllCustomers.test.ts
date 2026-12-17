// Ticket #315: the log masker got its customer list from search('', true), which stops at 500 rows, so every customer after the 500th
// (alphabetically) went into app.log and the diagnostics file in clear text. Requirement (#158, #315): every customer, active or inactive,
// however many there are, is known to the masker.
//   A1 through the real container, the 501st customer's name and company are masked in the log file.
//   A2 an inactive customer past the 500th is masked too.
import { describe, expect, it } from 'vitest';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Database } from '../src/infra/Database';
import { Logger } from '../src/infra/Logger';
import { AppContainer } from '../src/main/AppContainer';
import { customerInput } from './helpers';

/** 500 customers who sort before every name used below, so the customers of interest are past the 500th. */
function fiveHundredFirst(app: AppContainer): void {
  for (let i = 0; i < 500; i++) {
    const n = String(i).padStart(3, '0');
    app.customerService.create(customerInput({ name: `Aaa Person${n}`, companyName: '', email: `p${n}@example.com`, phone: `082 555 1${n}` }));
  }
}

/** A fresh logger wired by a fresh container, so the masker reads the customer list after every customer exists. */
function logOnce(db: Database, line: string): string {
  const file = join(mkdtempSync(join(tmpdir(), 'mask-all-')), 'app.log');
  const logger = new Logger(file);
  new AppContainer(db, logger);
  logger.warn(line); logger.flush();
  return readFileSync(file, 'utf8');
}

describe('the log masker knows every customer (#315)', () => {
  it('A1: the 501st customer is masked in the log file', () => {
    const db = new Database(':memory:'); db.open();
    const setup = new AppContainer(db);
    fiveHundredFirst(setup);
    setup.customerService.create(customerInput({ name: 'Zelda Mokoena', companyName: 'Mokoena Saddles', email: 'zelda@example.com', phone: '082 555 0199' }));
    const text = logOnce(db, 'first: Aaa Person001 | last: Zelda Mokoena of Mokoena Saddles, zelda@example.com');
    expect(text).toContain('first: [name] | last: [name] of [name], [name]');   // a whole known term (e-mail too) becomes one [name]: Logger.write masks terms before e-mail patterns
    expect(text).not.toMatch(/zelda|mokoena|saddles/i);
  });

  it('A2: an inactive customer past the 500th is masked too', () => {
    const db = new Database(':memory:'); db.open();
    const setup = new AppContainer(db);
    fiveHundredFirst(setup);
    const gone = setup.customerService.create(customerInput({ name: 'Yusuf Pillay', companyName: 'Pillay Tack', email: 'yusuf@example.com', phone: '082 555 0198' }));
    setup.customerService.deactivate(gone.id);
    const text = logOnce(db, 'old order of Yusuf Pillay (Pillay Tack)');
    expect(text).not.toMatch(/yusuf|pillay|tack/i);
  });
});
