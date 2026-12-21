import type { Log } from "@/modules/shared/domain/port/logger";

/**
 * Timers for the local background jobs, tracked so shutdown can clear them, plus the runs still in flight
 * so shutdown can wait for them. After `stop()` no new run starts.
 */
export class BackgroundJobs {
  private readonly timeouts: Set<ReturnType<typeof setTimeout>> = new Set<ReturnType<typeof setTimeout>>();
  private readonly intervals: Set<ReturnType<typeof setInterval>> = new Set<ReturnType<typeof setInterval>>();
  private readonly inFlight: Set<Promise<void>> = new Set<Promise<void>>();
  private stopped: boolean = false;

  constructor(private readonly log: Log) {}

  /** Runs `task` once after `delayMs`. */
  once(name: string, delayMs: number, task: () => Promise<void>): void {
    if (this.stopped) return;
    const timeout: ReturnType<typeof setTimeout> = setTimeout(() => {
      this.timeouts.delete(timeout);
      void this.run(name, task);
    }, delayMs);
    this.timeouts.add(timeout);
  }

  /** Runs `task` every `intervalMs`. */
  every(name: string, intervalMs: number, task: () => Promise<void>): void {
    if (this.stopped) return;
    const interval: ReturnType<typeof setInterval> = setInterval(() => void this.run(name, task), intervalMs);
    this.intervals.add(interval);
  }

  /** Runs `task` now and tracks it until it settles. Errors are logged, never thrown. */
  run(name: string, task: () => Promise<void>): Promise<void> {
    if (this.stopped) return Promise.resolve();
    const running: Promise<void> = task()
      .catch((error: Error) => this.log.error(`${name}: ${error.message}`))
      .finally(() => this.inFlight.delete(running));
    this.inFlight.add(running);
    return running;
  }

  /** Clears every timer; runs already started keep going (see `idle()`). */
  stop(): void {
    this.stopped = true;
    for (const timeout of this.timeouts) clearTimeout(timeout);
    for (const interval of this.intervals) clearInterval(interval);
    this.timeouts.clear();
    this.intervals.clear();
  }

  /** Number of timers still armed (0 after `stop()`). */
  get timerCount(): number {
    return this.timeouts.size + this.intervals.size;
  }

  /** Resolves once every run in flight has settled. */
  async idle(): Promise<void> {
    await Promise.all([...this.inFlight]);
  }
}
