/** Keys whose values are never written to a log (customer and banking data, free text, secrets). Matched anywhere in the key name. */
const SENSITIVE_KEY = /name|email|phone|address|bank|account|iban|branch|swift|routing|card|note|subject|password|token|secret|terms|description/i;
const MAX_STRING = 300;
const MAX_DEPTH = 4;

/**
 * Removes anything personal from text before it can reach a log file (ticket #97, privacy rule: customer and banking data never in logs).
 * @param text any text, for example an error message
 * @param limit the longest result allowed; longer text is cut and marked
 * @returns the text with e-mail addresses, long digit runs (phone / account numbers) and the Windows or Unix home folder masked
 */
export function redactText(text: string, limit: number = MAX_STRING): string {
  // Work on a bounded head only: the patterns below are slow on a huge unbroken text, and only the first `limit` characters are kept anyway.
  const keep = limit * 8 + 1000;
  const masked = maskPaths(text.length > keep ? text.slice(0, keep) : text)
    // The lookbehind lets the pattern start only at the beginning of a word, not at every letter of a long one: without it the work grew with the square of the text length (#561).
    .replace(/(?<![\w.+-])[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, '[email]')
    .replace(/\b[A-Z]{2}\d{2}[A-Z0-9]{10,30}\b/g, '[account]')
    .replace(/\d[\d\s-]{5,}\d/g, '[number]');
  return masked.length > limit || text.length > keep ? `${masked.slice(0, limit)}…[cut]` : masked;
}

/**
 * Hides folder and file paths: a customer's name can be a folder name. Drive paths, network (UNC) paths, home folders and absolute Unix paths become
 * `[path]` or `~`. Public web addresses are kept.
 * @param text any text
 * @returns the text with paths masked
 */
export function maskPaths(text: string): string {
  return text
    .replace(/[A-Za-z]:\\Users\\[^\\/\s"']+/gi, '~')
    .replace(/\/(?:home|Users)\/[^/\s"']+/g, '~')
    .replace(/\\\\[^\\/:*?"<>|\r\n']+\\[^:*?"<>|\r\n']*/g, '[path]')
    .replace(/[A-Za-z]:\\[^:*?"<>|\r\n']*/g, '[path]')
    .replace(/(?<![\w:/.~-])\/(?:[\w.\- ]+\/)+[\w.\- ]*/g, '[path]');
}

/**
 * Cleans a stack trace: the message line is fully masked, the code lines ("at fn (file:line:col)") keep their file and line numbers so errors can still be
 * debugged, and only the user's home folder is hidden in them.
 * @param stack the stack text of an error
 * @returns the cleaned stack, at most 1,500 characters
 */
export function redactStack(stack: string): string {
  const home = (t: string) => t.replace(/[A-Za-z]:\\Users\\[^\\/\s"')]+/gi, '~').replace(/\/(?:home|Users)\/[^/\s"')]+/g, '~');
  const cleaned = stack.split('\n').map(l => (/^\s+at\s/.test(l) ? home(l) : redactText(l, 600))).join('\n');
  return cleaned.length > 1500 ? `${cleaned.slice(0, 1500)}…[cut]` : cleaned;
}

/**
 * Makes a value safe to log: masks values under sensitive keys, masks personal text, limits length and nesting.
 * @param value anything JSON-like (object, array, string, number, boolean, null)
 * @param depth how deep we are already (callers leave this out)
 * @returns a copy that holds no personal data and is small enough to write
 */
export function redactValue(value: unknown, depth: number = 0): unknown {
  if (value === null || typeof value === 'number' || typeof value === 'boolean') return value;
  if (typeof value === 'string') return redactText(value);
  if (depth >= MAX_DEPTH) return '[too deep]';
  if (Array.isArray(value)) return value.slice(0, 30).map(v => redactValue(v, depth + 1));
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) out[k] = SENSITIVE_KEY.test(k) ? '[hidden]' : redactValue(v, depth + 1);
    return out;
  }
  return String(typeof value);
}
