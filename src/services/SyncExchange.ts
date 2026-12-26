import { randomBytes } from 'node:crypto';
import { clockGap, deletionsToApply, idsToFetch, inParts, type Stamp } from '../domain/SyncRules';
import type { LogoSharing } from './LogoSharing';
import { SETTINGS_ID, SYNC_KINDS, type SyncRepository } from '../repositories/SyncRepository';

/** The most records asked for in one message, so a first copy of a big shop never builds one huge message. */
export const RECORDS_PER_MESSAGE = 200;

/** The most bytes of records in one answer. Records can be large (long notes), so counting them is not enough; the link refuses 16 MB. */
export const MAX_ANSWER_BYTES = 8 * 1024 * 1024;

/**
 * Keeps records from the front of the list until the answer would pass {@link MAX_ANSWER_BYTES} (always at least one, so progress is made).
 * @param records the records asked for, in order
 * @returns the front part that fits; the asking PC asks again for the rest
 */
function fitAnswer<T>(records: T[]): T[] {
  let bytes = 0;
  const out: T[] = [];
  for (const r of records) {
    bytes += JSON.stringify(r).length;
    if (out.length > 0 && bytes > MAX_ANSWER_BYTES) break;
    out.push(r);
  }
  return out;
}

/** What one pull from another PC did. `clockGap`: how far apart the two PCs' clocks are, in words, when more than 5 minutes (#417). */
export interface PullResult { applied: number; waiting: number; problems: string[]; clockGap: string | null }

/** Thrown when the other PC runs a different Quote.ED version: PCs only sync when every PC has the same version. */
export class SyncVersionError extends Error {
  /** @param theirs the other PC's app version, for the message */
  constructor(readonly theirs: string) { super('different app version'); }
}

/** Thrown when the other PC got the question but could not answer it (#420): it was reached, so the problem is on that PC. */
export class SyncAnswerError extends Error {}

/**
 * The questions PCs in a sync group ask each other (#383), without any network: `answer` is the side that is asked, `pullFrom` the side
 * that asks. Every question carries a fresh random tag that the answer must repeat, so an old answer cannot be played back.
 * Only pulling exists: each PC fetches what is newer elsewhere and writes only its own database.
 */
export class SyncExchange {
  /**
   * @param repo this PC's sync data
   * @param schema this PC's database version: PCs sync only when it is the same
   * @param appVersion this PC's app version, told to the other PC when versions differ
   * @param now this PC's clock in ms since 1970, sent in the summary answer and compared with the other PC's (#417; tests set another)
   * @param isStarter whether sync was started on this PC: only that PC hands out number letters (#416)
   * @param logos this PC's logo file, offered to the other PCs and replaced by the main PC's (#475); left out where logos are not shared
   */
  constructor(private readonly repo: SyncRepository, private readonly schema: number, private readonly appVersion: string, private readonly now: () => number = Date.now, private readonly isStarter: () => boolean = () => false, private readonly logos: LogoSharing | null = null) {}

  /**
   * Answers one question from another PC in the group. A malformed question gets an error answer; nothing here writes.
   * @param q the question, already decrypted
   * @returns the answer
   */
  answer(q: unknown): object {
    const r = (typeof q === 'object' && q !== null ? q : {}) as Record<string, unknown>;
    const c = typeof r.c === 'string' ? r.c.slice(0, 64) : '';
    if (r.schema !== this.schema) return { c, error: 'version', app: this.appVersion };
    if (r.op === 'summary') return { c, digests: this.repo.digests(), counts: this.repo.counts(), now: new Date(this.now()).toISOString(), starter: this.isStarter() };   // starter: the main PC, whose settings the others take (#458)
    if (r.op === 'join') {   // the one question that writes here: the joining PC is listed and gets its number letter (#385)
      if (!this.isStarter()) return { c, error: 'not the first PC' };   // letters come only from the PC where sync was started (#416)
      if (typeof r.pc !== 'string' || !/^[0-9a-f]{16}$/.test(r.pc) || typeof r.name !== 'string') return { c, error: 'bad question' };
      const letter = this.repo.letterFor(r.pc, r.name);
      return letter ? { c, letter } : { c, error: 'no letters' };
    }
    if (r.op === 'logo') return { c, ...(this.logos?.offer(typeof r.have === 'string' ? r.have.slice(0, 64) : '') ?? { none: true }) };   // the main PC's logo file (#475)
    const kind = this.repo.kind(r.kind);
    if (!kind) return { c, error: 'bad question' };
    if (r.op === 'versions') return { c, ...this.repo.versions(kind), hashes: Object.fromEntries(this.repo.contentHashes(kind)) };   // hashes: the content of each record, to break a tie on an equal time (#536)
    if (r.op === 'records' && Array.isArray(r.ids) && r.ids.length <= RECORDS_PER_MESSAGE && r.ids.every(i => typeof i === 'string')) return { c, records: fitAnswer(this.repo.records(kind, r.ids as string[])) };
    return { c, error: 'bad question' };
  }

  /**
   * Asks another PC one question with a fresh tag and checks the answer repeats it.
   * @param send asks the other PC one question and resolves with its answer
   * @param q the question
   * @returns the answer
   * @throws SyncVersionError when the other PC runs another version; Error when the answer does not match or reports an error
   */
  private async ask(send: (q: object) => Promise<unknown>, q: object): Promise<Record<string, unknown>> {
    const c = randomBytes(12).toString('hex');
    const a = await send({ ...q, c, schema: this.schema });
    const r = (typeof a === 'object' && a !== null ? a : {}) as Record<string, unknown>;
    if (r.c !== c) throw new Error('The other PC gave an answer that does not match the question.');
    if (r.error === 'version') throw new SyncVersionError(String(r.app ?? 'another version'));
    if (r.error) throw new SyncAnswerError('The other PC could not answer.');
    return r;
  }

  /**
   * How much another PC holds, to show before this PC takes its data.
   * @param send asks the other PC one question and resolves with its answer
   * @returns its counts of customers, products, materials, quotes and invoices
   */
  async countsFrom(send: (q: object) => Promise<unknown>): Promise<Record<string, number>> {
    const c = (await this.ask(send, { op: 'summary' })).counts;
    return typeof c === 'object' && c !== null ? c as Record<string, number> : {};
  }

  /**
   * Asks the PC where sync was started for this PC's number letter (it also lists this PC in the group). Any other PC refuses (#416).
   * @param send asks the other PC one question and resolves with its answer
   * @param pcId this PC's id
   * @param name this PC's name
   * @returns the letter
   * @throws Error when the other PC did not start the group, or the group has no letters left
   */
  async letterFrom(send: (q: object) => Promise<unknown>, pcId: string, name: string): Promise<string> {
    const r = await this.ask(send, { op: 'join', pc: pcId, name }).catch((e: Error) => { throw /could not answer/.test(e.message) ? new Error('The other PC gave no letter: it did not start the group, or no letters are left.') : e; });
    if (typeof r.letter !== 'string' || !/^[A-Z]$/.test(r.letter)) throw new Error('The other PC gave no number letter.');
    return r.letter;
  }

  /**
   * Fetches everything that is newer on another PC and applies it here, kind by kind, in the order that puts what a record points at first.
   * @param send asks the other PC one question and resolves with its answer
   * @param from the other PC's name, kept with an edit of this PC that its version replaced (#547)
   * @returns what was applied, what waits for a later round, problems to show, and how far apart the clocks are when more than 5 minutes
   * @throws SyncVersionError when the other PC runs another version; Error when it does not answer properly
   */
  async pullFrom(send: (q: object) => Promise<unknown>, from = 'another PC'): Promise<PullResult> {
    const ask = (q: object) => this.ask(send, q);
    const res: PullResult = { applied: 0, waiting: 0, problems: [], clockGap: null };
    const summary = await ask({ op: 'summary' });
    res.clockGap = clockGap(summary.now, this.now());   // measured as the answer arrives; the pull still runs (#417)
    const theirs = summary.digests as Record<string, unknown> | undefined;
    const mine = this.repo.digests();
    const fromMain = summary.starter === true;   // business settings follow the main PC only (#458)
    for (const kind of SYNC_KINDS) {
      if (!theirs || theirs[kind.name] === mine[kind.name]) continue;
      if (kind.name === SETTINGS_ID) {
        if (this.isStarter()) continue;   // the main PC never takes business settings from another PC (#458)
        if (fromMain) {                   // any other PC takes the main PC's, whatever the times say (#458)
          const got = await ask({ op: 'records', kind: kind.name, ids: [SETTINGS_ID] });
          const done = this.repo.apply(kind, Array.isArray(got.records) ? got.records : [], true);
          res.applied += done.applied; res.waiting += done.waiting; res.problems.push(...done.problems);
          continue;
        }
      }
      const v = await ask({ op: 'versions', kind: kind.name });
      const rows = stamps(v.rows), tombs = stamps(v.tombs);
      const held = this.repo.holdings(kind);
      res.applied += this.repo.applyDeletions(kind, deletionsToApply(tombs, held));
      for (const ids of inParts(idsToFetch(rows, held, hashMap(v.hashes)), RECORDS_PER_MESSAGE)) {
        let todo = ids;
        while (todo.length > 0) {   // an answer holds only what fits (#532): ask again for the rest until nothing more comes
          const got = await ask({ op: 'records', kind: kind.name, ids: todo });
          const recs: { id?: unknown }[] = Array.isArray(got.records) ? got.records : [];
          const done = this.repo.apply(kind, recs as never, false, from);
          res.applied += done.applied; res.waiting += done.waiting; res.problems.push(...done.problems);
          const gotIds = new Set(recs.map(x => x.id));
          const rest = todo.filter(i => !gotIds.has(i));
          todo = recs.length > 0 ? rest : [];
        }
      }
    }
    if (fromMain && !this.isStarter() && this.logos) {   // the logo file follows the main PC too (#475); only a changed file travels
      const got = await ask({ op: 'logo', have: this.logos.hash() }).catch((e: Error) => { if (e instanceof SyncAnswerError) return null; throw e; });   // an older main PC does not know the question: skip it
      if (got && !got.none && !got.same && this.logos.accept(got)) res.applied++;
    }
    return res;
  }
}

/**
 * Keeps only well-formed [syncId, time] pairs from another PC's answer.
 * @param x the list as received
 * @returns the pairs that are two short texts
 */
function stamps(x: unknown): Stamp[] {
  return Array.isArray(x) ? x.filter((s): s is Stamp => Array.isArray(s) && s.length === 2 && typeof s[0] === 'string' && typeof s[1] === 'string' && s[0].length <= 64 && s[1].length <= 40) : [];
}

/**
 * Keeps only well-formed content hashes from another PC's answer (#536).
 * @param x the object as received, syncId to hash
 * @returns the entries whose id and hash are short texts; empty when the other PC sent none
 */
function hashMap(x: unknown): Map<string, string> {
  const out = new Map<string, string>();
  if (typeof x === 'object' && x !== null) for (const [id, h] of Object.entries(x)) if (id.length <= 64 && typeof h === 'string' && h.length <= 64) out.set(id, h);
  return out;
}
