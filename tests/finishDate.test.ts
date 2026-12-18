// Job cards (ticket #199, owner decision): "Finish by" = the START date (the day the job was moved to In production) + the quote's Expected production time (a number and a unit).
// Expected values are worked out by hand on a calendar, not copied from the code.
//   F1  days: 2026-12-03 + 10 days = 2026-12-13
//   F2  weeks: 2026-12-03 + 3 weeks = 21 days = 2026-12-24
//   F3  months are calendar months: 2026-12-03 + 2 months = 2027-02-03
//   F4  a month that is too short for the day lands on its last day: 2026-01-31 + 1 month = 2026-02-28; leap year 2028-01-31 + 1 = 2028-02-29
//   F5  it crosses a year end and a leap day correctly: 2026-12-30 + 5 days = 2027-01-04; 2028-02-27 + 3 days = 2028-03-01
//   F6  units may be singular or plural, any letter case, with spaces around: "Week", " DAYS "
//   F7  a part of a day rounds UP to the next whole day (a job that needs 1.5 weeks = 10.5 days is not done after 10): 2026-12-01 + 1.5 weeks = 2026-12-12
//   F8  anything that cannot be worked out gives null, never a guess: empty or non-numeric time, zero or negative, an unknown unit, a bad date, part-months
import { describe, expect, it } from 'vitest';
import { finishBy } from '../src/ui/js/core/FinishDate.js';

describe('finish-by date (#199)', () => {
  it('F1: days', () => { expect(finishBy('2026-12-03', '10', 'days')).toBe('2026-12-13'); });
  it('F2: weeks', () => { expect(finishBy('2026-12-03', '3', 'weeks')).toBe('2026-12-24'); });
  it('F3: calendar months', () => { expect(finishBy('2026-12-03', '2', 'months')).toBe('2027-02-03'); });
  it('F4: a short month lands on its last day', () => {
    expect(finishBy('2026-01-31', '1', 'month')).toBe('2026-02-28');
    expect(finishBy('2028-01-31', '1', 'month')).toBe('2028-02-29');
    expect(finishBy('2026-03-31', '1', 'month')).toBe('2026-04-30');
  });
  it('F5: year end and leap day', () => {
    expect(finishBy('2026-12-30', '5', 'days')).toBe('2027-01-04');
    expect(finishBy('2028-02-27', '3', 'days')).toBe('2028-03-01');
  });
  it('F6: singular, plural, case and spaces are all fine', () => {
    expect(finishBy('2026-12-03', '1', 'Week')).toBe('2026-12-10');
    expect(finishBy('2026-12-03', '1', ' DAYS ')).toBe('2026-12-04');
    expect(finishBy('2026-12-03', ' 2 ', 'Day')).toBe('2026-12-05');
  });
  it('F7: a part of a day rounds up', () => {
    expect(finishBy('2026-12-01', '1.5', 'weeks')).toBe('2026-12-12');   // 10.5 days -> 11 days
    expect(finishBy('2026-12-01', '2.2', 'days')).toBe('2026-12-04');    // 2.2 days -> 3 days
  });
  it('F8: what cannot be worked out is null', () => {
    for (const [date, value, unit] of [
      ['2026-12-03', '', 'days'], ['2026-12-03', 'soon', 'days'], ['2026-12-03', '0', 'days'], ['2026-12-03', '-3', 'days'],
      ['2026-12-03', '3', 'fortnights'], ['2026-12-03', '3', ''], ['', '3', 'days'], ['not a date', '3', 'days'], ['2026-02-30', '3', 'days'],
      ['2026-12-03', '1.5', 'months'], ['2026-12-03', '1e3', 'days'], ['2026-12-03', '99999', 'weeks'],
    ] as const) expect(finishBy(date, value, unit), `${date} + ${value} ${unit}`).toBeNull();
  });
});
