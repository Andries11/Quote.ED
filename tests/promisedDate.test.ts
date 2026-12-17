// Ticket #248 (merchant request via the owner): a started job shows the date PROMISED to the customer (start day + the promised time on the quote,
// never the private per-line time), the quote PDF shows it under the "Expected production time" banner, and the app warns when a job nears it:
// first when HALF of the promised time has passed, then from 3 days before, and when it is overdue. Expected dates are worked out by hand.
//   W1  A started quote has promisedDate = start + promised time (5 Mar + 14 days = 19 Mar; 2 weeks = 19 Mar; 1 month = 5 Apr); not started = null
//   W2  The UI's finish-date rule and the service's give the same answer (one rule, two build folders)
//   W3  The quote PDF says "Promised completion date: 2026-03-19" under the banner only once the job is started
//   W4  Stages for a 14 day promise from 5 Mar (promised 19 Mar): 11 Mar OK, 12 Mar HALF (7 of 14 days used), 16 Mar SOON (3 left), 19 Mar SOON (due today), 20 Mar OVERDUE
//   W5  A short promise (4 days from 5 Mar, promised 9 Mar): 5 Mar OK, 6 Mar SOON (3 left)
//   W6  The wording says what is wrong and names the date
//   W7  Only jobs in production are warned about, most urgent first
//   W8  The job card shows the promised date and stage once started, and nothing before
import { describe, expect, it } from 'vitest';
import { finishBy as uiFinishBy } from '../src/ui/js/core/FinishDate.js';
import { finishBy } from '../src/domain/FinishDate';
import { promiseState, warningsFor } from '../src/ui/js/core/PromiseWatch.js';
import { buildJobCard, type JobQuote } from '../src/ui/js/views/job-cards/jobCard.js';
import { FixedClock, acceptedQuote, memoryApp } from './helpers';

const started = (productionValue = '14', productionUnit = 'days') => {
  const app = memoryApp(new FixedClock('2026-03-05'));
  const { quote } = acceptedQuote(app, { productionValue, productionUnit });
  return { app, id: quote.id, running: () => app.quoteService.changeStatus(quote.id, 'IN_PRODUCTION') };
};

describe('promised date on the quote (#248)', () => {
  it('W1: start + promised time; null before it starts', () => {
    const t = started(); expect(t.app.quoteService.get(t.id).promisedDate).toBeNull();
    expect(t.running().promisedDate).toBe('2026-03-19');
    expect(started('2', 'weeks').running().promisedDate).toBe('2026-03-19');
    expect(started('1', 'months').running().promisedDate).toBe('2026-04-05');
  });
  it('W2: both finish-date rules agree', () => {
    for (const [v, u] of [['14', 'days'], ['2', 'weeks'], ['1', 'months'], ['3', 'Days'], ['0', 'days'], ['5', 'years']]) expect(finishBy('2026-03-05', v, u)).toBe(uiFinishBy('2026-03-05', v, u));
  });
  it('W3: the PDF names the date under the banner once started', async () => {
    const t = started();
    expect(t.app.pdfService.quoteModel(t.id).highlight?.note).toBeUndefined();
    t.running();
    const m = t.app.pdfService.quoteModel(t.id);
    expect(m.highlight).toEqual({ label: 'Expected production time', value: '14 days', note: 'Promised completion date: 2026-03-19' });
  });
});

describe('when to warn (#248)', () => {
  const stage = (today: string, value = '14', unit = 'days') => promiseState('2026-03-05', finishBy('2026-03-05', value, unit)!, today).stage;
  it('W4: half, then 3 days, then overdue', () => {
    expect(stage('2026-03-11')).toBe('OK'); expect(stage('2026-03-12')).toBe('HALF'); expect(stage('2026-03-15')).toBe('HALF');
    expect(stage('2026-03-16')).toBe('SOON'); expect(stage('2026-03-19')).toBe('SOON'); expect(stage('2026-03-20')).toBe('OVERDUE');
  });
  it('W5: a short promise', () => { expect(stage('2026-03-05', '4')).toBe('OK'); expect(stage('2026-03-06', '4')).toBe('SOON'); });
  it('W6: the wording', () => {
    const t = (today: string) => promiseState('2026-03-05', '2026-03-19', today).text;
    expect(t('2026-03-10')).toBe('Promised completion: 2026-03-19');
    expect(t('2026-03-12')).toBe('Half the promised time has passed: 7 days left (promised 2026-03-19)');
    expect(t('2026-03-18')).toBe('Nearing the promised date: 1 day left (promised 2026-03-19)');
    expect(t('2026-03-19')).toBe('Due today (promised 2026-03-19)');
    expect(t('2026-03-22')).toBe('OVERDUE by 3 days (promised 2026-03-19)');
  });
  it('W7: only started jobs, most urgent first', () => {
    const q = (id: number, status: string, promisedDate: string | null) => ({ id, quoteNumber: `QT-${id}`, status, startedAt: '2026-03-05', promisedDate, customerSnapshot: null, customerId: null });
    const list = warningsFor([q(1, 'IN_PRODUCTION', '2026-03-19'), q(2, 'IN_PRODUCTION', '2026-03-16'), q(3, 'COMPLETED', '2026-03-10'), q(4, 'IN_PRODUCTION', '2026-03-30'), q(5, 'IN_PRODUCTION', '2026-03-12')], '2026-03-17');
    expect(list.map(w => w.quote.id)).toEqual([5, 2, 1]);   // 5 is 5 days overdue, 2 is 1 day overdue, 1 has 2 days left; 3 is completed and 4 is under half used
  });
});

describe('job card (#248)', () => {
  const quote = (over: Partial<JobQuote>): JobQuote => ({ id: 7, quoteNumber: 'QT-000007', subject: '', status: 'IN_PRODUCTION', quoteDate: '2026-03-01', startedAt: '2026-03-05', productionValue: '14', productionUnit: 'days',
    promisedDate: '2026-03-19', finalTotal: '1.00', currencyCode: 'ZAR', customerId: 2, customerSnapshot: null, items: [], ...over });
  it('W8: the promised date and stage show once started', () => {
    expect(buildJobCard(quote({}), undefined, undefined, '2026-03-16').promise).toEqual({ stage: 'SOON', text: 'Nearing the promised date: 3 days left (promised 2026-03-19)' });
    expect(buildJobCard(quote({ status: 'ACCEPTED', startedAt: null, promisedDate: null }), undefined, undefined, '2026-03-16').promise).toBeNull();
  });
});
