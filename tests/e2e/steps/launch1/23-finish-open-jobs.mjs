// Housekeeping for the later launches (#248): the app now opens a window when a started job is nearing its promised date, and the launch 2 and 3 steps
// expect a quiet start-up. Earlier steps leave started jobs behind, so they are all finished here; nothing is deleted.
import assert from 'node:assert/strict';

export default async function (t) {
  const { win, step } = t;
  await step('every started job is finished so the next launches start quietly (#248)', async () => {
    const call = async (svc, method, ...args) => { const r = await win.evaluate(([s, m, a]) => window.lq.call(s, m, ...a), [svc, method, args]); assert.ok(r.ok, JSON.stringify(r)); return r.value; };
    for (const q of await call('QuoteService', 'search', '', 'IN_PRODUCTION')) await call('QuoteService', 'changeStatus', q.id, 'COMPLETED');
    assert.equal((await call('QuoteService', 'search', '', 'IN_PRODUCTION')).length, 0);
  });
}
