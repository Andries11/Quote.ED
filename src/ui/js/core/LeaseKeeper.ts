/** How often an open edit screen renews its claim: every 30 seconds (#546, spec 7). */
export const RENEW_MS = 30_000;
/** How long an open edit screen may sit with no typing or clicking before its claim is released: 10 minutes (#546, spec 8). */
export const IDLE_MS = 10 * 60 * 1000;

/** What a {@link LeaseKeeper} does when its time comes. */
export interface LeaseActions {
  /** renews the claim (every {@link RENEW_MS}) */
  renew: () => void;
  /** the screen was idle for {@link IDLE_MS}: release the claim */
  idle: () => void;
  /** the user is active again after an idle release: claim the record again */
  resume: () => void;
}

/**
 * The timing of one open edit screen's claim, with no screen in it (#546): renews every 30 seconds, releases after 10 minutes without activity,
 * and asks to claim again when the user comes back. The screen calls `activity()` on every key press, click and change.
 */
export class LeaseKeeper {
  private renewTimer: ReturnType<typeof setInterval> | null = null;
  private idleTimer: ReturnType<typeof setTimeout> | null = null;
  private released = false;
  private running = false;

  /** @param act what to do when renewing, going idle and resuming */
  constructor(private readonly act: LeaseActions) {}

  /** Starts renewing and watching for idleness. */
  start(): void {
    this.running = true; this.released = false;
    this.arm();
  }

  /** Stops everything (the screen was closed). */
  stop(): void {
    this.running = false;
    if (this.renewTimer) clearInterval(this.renewTimer);
    if (this.idleTimer) clearTimeout(this.idleTimer);
    this.renewTimer = this.idleTimer = null;
  }

  /** The user typed, clicked or changed something: the idle time starts again, and a claim released for idleness is claimed again. */
  activity(): void {
    if (!this.running) return;
    if (this.released) { this.released = false; this.arm(); this.act.resume(); return; }
    if (this.idleTimer) clearTimeout(this.idleTimer);
    this.idleTimer = setTimeout(() => this.goIdle(), IDLE_MS);
  }

  /** Starts both timers. */
  private arm(): void {
    if (this.renewTimer) clearInterval(this.renewTimer);
    if (this.idleTimer) clearTimeout(this.idleTimer);
    this.renewTimer = setInterval(() => this.act.renew(), RENEW_MS);
    this.idleTimer = setTimeout(() => this.goIdle(), IDLE_MS);
  }

  /** No activity for {@link IDLE_MS}: stops renewing and tells the screen to release the claim. */
  private goIdle(): void {
    this.released = true;
    if (this.renewTimer) clearInterval(this.renewTimer);
    this.renewTimer = this.idleTimer = null;
    this.act.idle();
  }
}
