import { createHash } from 'node:crypto';

/** The mask that replaces a known name wherever it is found in log text. */
export const NAME_MASK = '[name]';
const MIN_TERM = 3;
const MIN_WORD = 4;
const MAX_TERMS = 10_000;
const MAX_WORDS = 2000;
const COMMON_WORD = 3;

/**
 * Masks the customer names (and company names, e-mails, phone numbers) that the app knows, wherever they appear in text that is about to be logged.
 * Patterns cannot recognise a name typed into free text; the customer list can (ticket #158). Matching ignores letter case and whole words only, so identifiers
 * such as "UpdateService" are never damaged by a customer called "Update". The list is re-read at most every 30 seconds, so a new customer is covered shortly after
 * it is created; the pattern is only rebuilt when the list really changed (#304). A provider that fails never breaks logging: the text is returned unchanged.
 */
export class SensitiveTerms {
  private pattern: RegExp | null = null;
  private loadedAt = Number.NEGATIVE_INFINITY;
  private fingerprint = '';   // of the terms the pattern was built from, so an unchanged list is not built again (#304)

  /**
   * @param provider gives the current terms: one entry per customer (an array of that customer's name, company, e-mail and phone), or a plain string for a single term. A word is "common" when it is shared by several different customers, never by one customer's own terms.
   * @param now the clock in milliseconds (replaceable in tests)
   * @param ttlMs how long a loaded list is used before it is read again
   */
  constructor(private readonly provider: () => Array<string | string[]>, private readonly now: () => number = Date.now, private readonly ttlMs: number = 30_000) {}

  /**
   * Replaces every known term in the text by "[name]".
   * @param text any text that is about to be written to the log
   * @returns the text with known names masked
   */
  readonly mask = (text: string): string => {
    this.refresh();
    return this.pattern ? text.replace(this.pattern, NAME_MASK) : text;
  };

  /** Reads the list again when it is older than the time-to-live, and builds a new pattern only when the list changed (#304). Any failure keeps the previous list. */
  private refresh(): void {
    const t = this.now();
    if (t - this.loadedAt < this.ttlMs) return;
    this.loadedAt = t;
    try {
      const terms = this.provider();
      const fingerprint = createHash('sha256').update(JSON.stringify(terms)).digest('hex');
      if (fingerprint === this.fingerprint) return;
      this.pattern = SensitiveTerms.build(terms);
      this.fingerprint = fingerprint;
    } catch { /* keep the previous list: logging must never break */ }
  }

  /**
   * Builds one case-insensitive whole-word pattern from the terms, longest first. A term with two or more words also contributes each of its words of 4 or more letters, unless that word belongs to 3 or more different customers (a common word).
   * @param terms the raw terms, grouped per customer (a plain string is a group of one)
   * @returns the pattern, or null when there is nothing to mask
   */
  private static build(terms: Array<string | string[]>): RegExp | null {
    const full = new Set<string>();
    const wordCount = new Map<string, number>();
    for (const group of terms) {
      const seen = new Set<string>();
      for (const raw of Array.isArray(group) ? group : [group]) {
        const term = String(raw ?? '').trim().replace(/\s+/g, ' ');
        if (term.length < MIN_TERM) continue;
        full.add(term);
        const words = term.split(' ');
        if (words.length >= 2) for (const w of words) { const letters = w.replace(/[^\p{L}]/gu, ''); if (letters.length >= MIN_WORD && letters === w) seen.add(w.toLowerCase()); }
      }
      for (const w of seen) wordCount.set(w, (wordCount.get(w) ?? 0) + 1);
    }
    // Whole terms come first and are never crowded out by derived words; a word shared by many terms ("Leather", "Trading") is common, so it is not masked on its own.
    const words = [...wordCount].filter(([, n]) => n < COMMON_WORD).map(([w]) => w).slice(0, MAX_WORDS);
    const all = [...[...full].slice(0, MAX_TERMS), ...words];
    const body = SensitiveTerms.trie(all.map(t => t.toLowerCase()));
    return body ? new RegExp(`(?<![\\p{L}\\p{N}_])(?:${body})(?![\\p{L}\\p{N}_])`, 'giu') : null;
  }

  /**
   * Turns the terms into one regular-expression body that shares common prefixes (a trie), so the cost of matching does not grow with the number of terms. Longer terms win over their own prefixes; runs of spaces match any whitespace.
   * @param terms the lower-cased terms
   * @returns the pattern body, or '' when there are no terms
   */
  private static trie(terms: string[]): string {
    type Node = { next: Map<string, Node>; end: boolean };
    const root: Node = { next: new Map(), end: false };
    for (const t of terms) {
      let n = root;
      for (const ch of t) { let c = n.next.get(ch); if (!c) { c = { next: new Map(), end: false }; n.next.set(ch, c); } n = c; }
      n.end = true;
    }
    const emit = (n: Node): string => {
      const alts = [...n.next].map(([ch, c]) => (ch === ' ' ? '\\s+' : ch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')) + emit(c));
      if (!alts.length) return '';
      const group = alts.length === 1 ? alts[0] : `(?:${alts.join('|')})`;
      return n.end ? `(?:${group})?` : group;
    };
    return emit(root);
  }
}
