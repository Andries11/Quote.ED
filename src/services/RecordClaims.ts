/** How long a claim lasts without being renewed: 2 minutes (#546). Screens renew every 30 seconds while they stay open. */
export const LEASE_MS = 2 * 60 * 1000;

/** A claim this old (in ms, by this PC's own clock) is settled: a claim that only has an earlier clock time can no longer take the record (#546). */
export const SETTLE_MS = 5_000;

/** The most claims one PC keeps. Claims live in memory only, and nothing may grow without limit. */
export const MAX_CLAIMS = 1000;

/** Who asks for a record, and when by their own clock (ms since 1970). */
export interface ClaimRequest { pc: string; name: string; at: number }

/** What a PC knows about who holds a record. `since`: when this PC stored the claim; `expires`: when the lease ends. */
export interface Claim extends ClaimRequest { since: number; expires: number }

/** The answer to a claim: granted, or refused with the name of the PC that holds the record. */
export type Decision = { ok: true } | { ok: false; holder: string };

/**
 * Whether one claim is earlier than another: the earlier time wins, and at identical times the smaller PC id (#546, spec 10), so every PC picks the same winner.
 * @param a the first claim
 * @param b the second claim
 * @returns true when `a` beats `b`
 */
function beats(a: ClaimRequest, b: ClaimRequest): boolean { return a.at < b.at || (a.at === b.at && a.pc < b.pc); }

/**
 * The claims on records that one PC knows about, its own and those other PCs announced (#546, record edit lock). Held in memory only: nothing
 * is stored, so a restart forgets them and a claim whose PC crashed ends by itself when its lease runs out. A claim is one per record,
 * whichever screen or tab asked.
 */
export class RecordClaims {
  private readonly claims = new Map<string, Claim>();

  /**
   * @param now this PC's clock in ms since 1970 (tests set another)
   * @param leaseMs how long a claim lasts without renewal
   */
  constructor(private readonly now: () => number = Date.now, private readonly leaseMs: number = LEASE_MS) {}

  /** @returns how many live claims this PC holds in memory */
  get size(): number { this.purge(); return this.claims.size; }

  /**
   * Decides a claim on a record: free, or already this PC's (a renewal), or lost to a claim that is earlier and not yet settled, or refused.
   * @param key the record, kind and sync id
   * @param req who asks and when by their clock
   * @returns granted, or refused with the holder's name
   */
  decide(key: string, req: ClaimRequest): Decision {
    const t = this.now();
    let cur = this.claims.get(key);
    if (cur && cur.expires <= t) { this.claims.delete(key); cur = undefined; }
    if (!cur) {
      if (this.claims.size >= MAX_CLAIMS) { this.purge(); if (this.claims.size >= MAX_CLAIMS) return { ok: false, holder: 'another PC' }; }
      this.claims.set(key, { ...req, since: t, expires: t + this.leaseMs });
      return { ok: true };
    }
    if (cur.pc === req.pc) { cur.expires = t + this.leaseMs; cur.name = req.name; return { ok: true }; }   // a renewal
    if (t - cur.since < SETTLE_MS && beats(req, cur)) { this.claims.set(key, { ...req, since: t, expires: t + this.leaseMs }); return { ok: true }; }   // two PCs asked at once
    return { ok: false, holder: cur.name };
  }

  /**
   * Frees a record, only if `pc` is the one that holds it.
   * @param key the record
   * @param pc the PC releasing it
   */
  release(key: string, pc: string): void { if (this.claims.get(key)?.pc === pc) this.claims.delete(key); }

  /**
   * @param key the record
   * @returns the live claim on it, or null when it is free
   */
  holder(key: string): Claim | null {
    const c = this.claims.get(key);
    if (c && c.expires <= this.now()) { this.claims.delete(key); return null; }
    return c ?? null;
  }

  /** Drops every claim whose lease has ended. */
  private purge(): void { const t = this.now(); for (const [k, c] of this.claims) if (c.expires <= t) this.claims.delete(k); }
}
