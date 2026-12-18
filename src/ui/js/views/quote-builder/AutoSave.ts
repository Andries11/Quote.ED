/** Saves the quote quietly a moment after the user stops typing, so nothing is lost if they wander off (#393). */
export class AutoSave {
  /** True once the user has left the screen: a save still waiting must not fire after that. */
  private stopped = false;
  /** True while a save is running, so two never overlap. */
  private running = false;
  /** Restarts the wait; the save runs when the user has paused. */
  readonly touch: () => void;

  /**
   * @param ready says whether a save is allowed right now (not amending, not finished, something worth saving, no question open)
   * @param save performs the silent save
   * @param waitMs how long the user must pause before the save runs
   */
  constructor(private readonly ready: () => boolean, private readonly save: () => Promise<unknown>, waitMs = 1500) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    this.touch = () => { clearTimeout(timer); timer = setTimeout(() => void this.run(), waitMs); };
  }

  /** Cancels anything still waiting; called when the user leaves the screen. */
  stop(): void { this.stopped = true; }

  /** Runs one save if allowed. */
  private async run(): Promise<void> {
    if (this.stopped || this.running || !this.ready()) return;
    this.running = true;
    try { await this.save(); } finally { this.running = false; }
  }
}
