import { describe, it, expect } from 'vitest';
import { DiagnosticsService } from '../src/infra/DiagnosticsService';
import { Logger } from '../src/infra/Logger';

// Umbrella #509. Requirement (DiagnosticsService doc): "flooding beyond 20 events a second is dropped". That is a per-second limit: a quiet second
// afterwards must let events through again. Found: recordEvent() compares `now - windowStart >= 1000`; when the PC clock moves BACKWARDS (Windows time
// sync, daylight-saving change done by hand, battery-backed clock reset, an owner fixing a wrong date) the difference is negative, the window never
// restarts, and EVERY screen/action event is silently dropped until the clock catches up again (here: one hour), so the diagnostics file sent to the
// developer is empty exactly when something is wrong with the clock.
describe('the event limit recovers after the clock goes backwards (#509)', () => {
  it('20 events, the clock jumps back one hour, then a normal second later events are recorded again', () => {
    let t = Date.UTC(2026, 11, 26, 10, 0, 0);
    let recorded = 0;
    const log = new Logger(null); log.event = (() => { recorded++; }) as Logger['event'];
    const d = new DiagnosticsService(log, undefined, () => t);
    for (let i = 0; i < 20; i++) d.recordEvent({ type: 'nav', name: 'quotes' });
    expect(recorded).toBe(20);
    t -= 3_600_000;                                   // clock set back one hour
    d.recordEvent({ type: 'nav', name: 'quotes' });   // (may count as the 21st: dropped is fine here)
    t += 5_000;                                       // five quiet seconds later on the new clock
    const before = recorded;
    d.recordEvent({ type: 'nav', name: 'quotes' });
    expect(recorded).toBe(before + 1);
  });
});
