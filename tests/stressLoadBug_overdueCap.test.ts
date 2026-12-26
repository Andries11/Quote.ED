// BUG (Kimiko-2 load sweep). Requirement: ticket #481 (owner): the "Overdue quotes" screen lists the people whose jobs are past the promised date, with how
// many each has. The screen (src/ui/js/views/OverdueView.ts and OverdueCustomerView.ts) gets its data from quotes.search('', 'IN_PRODUCTION'), which is capped
// at 500 newest quotes (QuoteRepository.search LIMIT 500). With more than 500 jobs in production the OLDEST ones, which are the MOST overdue, are silently
// left out and the counts are too low. Not data loss (nothing is deleted) but the owner is told a wrong, smaller number of late jobs.
import { describe, it, expect } from 'vitest';
import { join } from 'node:path';
import { Database } from '../src/infra/Database';
import { Logger } from '../src/infra/Logger';
import { AppContainer } from '../src/main/AppContainer';
import { groupOverdue } from '../src/ui/js/core/OverdueGroups.js';
import { FixedClock, tempDir } from './helpers';
import { bulkLoad } from './loadData';

describe('overdue screen with more than 500 jobs in production', () => {
  it('the quotes the screen can obtain cover all 700 jobs promised long ago (started 2025-01-10, 3 days, so promised 2025-01-13; today 2026-12-26)', () => {
    const db = new Database(join(tempDir(), 'od.sqlite')); db.open();
    bulkLoad(db.raw, { customers: 30, quotes: 10, inProduction: 700 });
    const app = new AppContainer(db, new Logger(null), new FixedClock('2026-12-26'));
    const inProduction = (db.raw.prepare("SELECT COUNT(*) n FROM quote WHERE status = 'IN_PRODUCTION'").get() as { n: number }).n;
    expect(inProduction).toBeGreaterThanOrEqual(700);
    const fromScreenSource = app.quoteService.search('', 'IN_PRODUCTION');
    const shown = groupOverdue(fromScreenSource, '2026-12-26').reduce((n, g) => n + g.quotes.length, 0);
    expect(shown, 'jobs the Overdue screen would count').toBe(inProduction);
    db.close();
  });
});
