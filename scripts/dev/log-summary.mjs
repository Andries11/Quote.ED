// Digest of an exported diagnostics file (ticket #99): short enough to read cheaply, enough to see what went wrong.
// Usage: npm run logs:summary -- <path to QuoteED-diagnostics-....txt>      (a raw app.log works too)
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/**
 * Reads the JSON log lines of a diagnostics bundle (only the FULL LOG part, so nothing is counted twice) or of a raw app.log.
 * @param {string} text the file content
 * @returns {object[]} the parsed log lines, oldest first
 */
export function parseLines(text) {
  const marker = text.indexOf('== FULL LOG');
  const body = marker >= 0 ? text.slice(marker) : text;
  return body.split('\n').filter(l => l.startsWith('{')).map(l => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
}

/**
 * Builds the short report: system facts, crashes, errors grouped with counts, slow calls, and the timeline of the last session.
 * @param {string} text the content of a diagnostics file or app.log
 * @returns {string} the report as plain text
 */
export function summarize(text) {
  const lines = parseLines(text);
  const out = [];
  const sys = /== SYSTEM ==\n([\s\S]*?)\n\n==/.exec(text)?.[1];
  if (sys) { try { const s = JSON.parse(sys); out.push(`App ${s.appVersion} on ${s.os}, schema ${s.schemaVersion}, database ${s.databaseBytes} bytes, free disk ${s.diskFreeBytes}`); } catch { out.push('System block unreadable'); } }
  if (!lines.length) return [...out, 'No log lines found.'].join('\n');
  const sessions = [...new Set(lines.map(l => l.session))];
  out.push(`${lines.length} lines, ${sessions.length} session(s), ${lines[0].t} to ${lines.at(-1).t}`);

  const crashes = lines.filter(l => /did not exit cleanly/.test(l.message));
  if (crashes.length) out.push(`CRASHES: ${crashes.length} (last run did not exit cleanly) at ${crashes.map(c => c.t).join(', ')}`);

  const errs = new Map();
  for (const l of lines.filter(l => l.level === 'ERROR')) {
    const key = `${l.message}${l.error?.message ? ` - ${l.error.message}` : ''}`;
    const e = errs.get(key) ?? { n: 0, first: l.t, last: l.t, crumbs: l.breadcrumbs ?? [] };
    e.n++; e.last = l.t; e.crumbs = l.breadcrumbs ?? e.crumbs; errs.set(key, e);
  }
  out.push(errs.size ? 'ERRORS (most frequent first):' : 'No errors.');
  for (const [k, e] of [...errs].sort((a, b) => b[1].n - a[1].n).slice(0, 10)) out.push(`  ${e.n}x ${k}  [${e.first} .. ${e.last}]\n     before the last one: ${e.crumbs.slice(-5).map(c => c.event).join(' > ') || '(no actions recorded)'}`);

  const warns = new Map();
  for (const l of lines.filter(l => l.level === 'WARN' && !/did not exit cleanly/.test(l.message))) warns.set(l.message, (warns.get(l.message) ?? 0) + 1);
  if (warns.size) { out.push('WARNINGS:'); for (const [k, n] of [...warns].sort((a, b) => b[1] - a[1]).slice(0, 8)) out.push(`  ${n}x ${k}`); }

  const slow = lines.filter(l => l.message === 'slow call').sort((a, b) => b.ms - a.ms).slice(0, 5);
  if (slow.length) out.push(`SLOWEST CALLS: ${slow.map(s => `${s.call} ${s.ms}ms`).join(', ')}`);

  const last = lines.filter(l => l.session === sessions.at(-1));
  out.push(`LAST SESSION (${sessions.at(-1)}), final 15 events:`);
  for (const l of last.slice(-15)) out.push(`  ${l.t.slice(11, 19)} ${l.level.padEnd(5)} ${l.message}`);
  return out.join('\n');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const file = process.argv[2];
  if (!file) { console.error('Usage: npm run logs:summary -- <diagnostics file>'); process.exit(1); }
  console.log(summarize(readFileSync(file, 'utf8')));
}
