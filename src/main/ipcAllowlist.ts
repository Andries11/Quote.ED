import { ARG_RULES } from './ipcArgs';

/**
 * Groups the argument rules by service: the one table of what the renderer may call is ARG_RULES (#450).
 * @param rules the rule table, keyed "Service.method"
 * @returns each service with its method names, in the order they are written in the table (own properties only)
 */
function allowlistFrom(rules: Readonly<Record<string, unknown>>): Readonly<Record<string, readonly string[]>> {
  const out: Record<string, string[]> = {};
  for (const key of Object.keys(rules)) {
    const dot = key.indexOf('.');
    const service = key.slice(0, dot), method = key.slice(dot + 1);
    (Object.prototype.hasOwnProperty.call(out, service) ? out[service] : (out[service] = [])).push(method);
  }
  return out;
}

/**
 * The ONLY service methods the renderer may call (issue #8). Anything else, even a real public method, is refused.
 * Derived from ARG_RULES in ipcArgs.ts (#450): to expose a new operation to the UI, give it an argument rule there, and list it in
 * tests/ipcAllowlistPinned.test.ts so the change shows in review. tests/ipcSecurity.test.ts checks that every call
 * made by src/ui/js/core/Services.ts is listed and that no stale entries remain.
 */
export const IPC_ALLOWLIST: Readonly<Record<string, readonly string[]>> = allowlistFrom(ARG_RULES);
