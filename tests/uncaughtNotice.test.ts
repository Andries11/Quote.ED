// Ticket #267: an uncaught exception was only logged; the user was never told and the app carried on. Requirement (ticket + coordinator, 26 Dec 2026):
// log it, write the log to disk, TELL the user in plain words, let them choose to keep working or close, and do not bury them in dialogs.
//   U1 the error is logged and the log is flushed before anything is shown
//   U2 the user is told once, in plain words that name no technical term; a second and third error in the same run add log lines but no second dialog
//   U3 "Keep working" leaves the app running; "Close Quote.ED" quits it
//   U4 a dialog that fails, or a logger that throws, never makes things worse (the handler itself never throws)
import { describe, expect, it } from 'vitest';
import { makeUncaughtHandler } from '../src/main/uncaughtNotice';
import { unexpectedProblemMessage } from '../src/main/startupMessage';

function rig(choice: number | 'fail' = 0) {
  const calls: string[] = [];
  const handler = makeUncaughtHandler({
    log: e => calls.push(`log:${(e as Error).message}`),
    flush: () => calls.push('flush'),
    ask: async () => { calls.push('ask'); if (choice === 'fail') throw new Error('no window'); return choice; },
    quit: () => calls.push('quit'),
  });
  return { calls, handler };
}
const tick = () => new Promise(r => setTimeout(r, 0));

describe('uncaught exception handler (#267)', () => {
  it('U1: logs and flushes before asking', async () => {
    const { calls, handler } = rig(); handler(new Error('boom')); await tick();
    expect(calls.slice(0, 3)).toEqual(['log:boom', 'flush', 'ask']);
  });
  it('U2: tells the user once, however many errors follow', async () => {
    const { calls, handler } = rig(); handler(new Error('a')); handler(new Error('b')); handler(new Error('c')); await tick();
    expect(calls.filter(c => c === 'ask')).toHaveLength(1);
    expect(calls.filter(c => c.startsWith('log:'))).toHaveLength(3);
    const m = unexpectedProblemMessage();
    expect(`${m.message} ${m.detail}`).not.toMatch(/exception|stack|uncaught|undefined|null|error code/i);
    expect(m.buttons).toEqual(['Keep working', 'Close Quote.ED']);
  });
  it('U3: Keep working carries on; Close Quote.ED quits', async () => {
    const keep = rig(0); keep.handler(new Error('x')); await tick();
    expect(keep.calls).not.toContain('quit');
    const close = rig(1); close.handler(new Error('x')); await tick();
    expect(close.calls).toContain('quit');
  });
  it('U4: a failing dialog or logger never makes the handler throw, and does not quit the app', async () => {
    const { calls, handler } = rig('fail');
    expect(() => handler(new Error('x'))).not.toThrow(); await tick();
    expect(calls).not.toContain('quit');
    const bad = makeUncaughtHandler({ log: () => { throw new Error('disk'); }, flush: () => { throw new Error('disk'); }, ask: async () => 0, quit: () => undefined });
    expect(() => bad(new Error('x'))).not.toThrow(); await tick();
  });
});
