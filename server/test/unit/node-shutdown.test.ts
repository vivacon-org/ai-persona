import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Log } from "@/modules/shared/domain/port/logger";
import { BackgroundJobs } from "@/node/background-jobs";
import { shutdown, type ShutdownDeps } from "@/node/graceful-shutdown";

type Recorded = { lines: string[]; flushed: number; log: Log };

function recordingLog(): Recorded {
  const recorded: Recorded = {
    lines: [],
    flushed: 0,
    log: {
      info: (message: string) => recorded.lines.push(`info ${message}`),
      warn: (message: string) => recorded.lines.push(`warn ${message}`),
      error: (message: string) => recorded.lines.push(`error ${message}`),
      flush: async () => {
        recorded.flushed++;
      },
    },
  };
  return recorded;
}

describe("BackgroundJobs", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("runs timers until stop(), then clears them all", async () => {
    const recorded: Recorded = recordingLog();
    const jobs: BackgroundJobs = new BackgroundJobs(recorded.log);
    let runs: number = 0;
    jobs.once("first", 5, async () => void runs++);
    jobs.every("tick", 10, async () => void runs++);
    expect(jobs.timerCount).toBe(2);
    await vi.advanceTimersByTimeAsync(25);
    expect(runs).toBe(3);
    jobs.stop();
    expect(jobs.timerCount).toBe(0);
    await vi.advanceTimersByTimeAsync(100);
    expect(runs).toBe(3);
    jobs.every("late", 1, async () => void runs++);
    expect(jobs.timerCount).toBe(0);
  });

  it("logs a failing run with its name and tracks runs in flight", async () => {
    const recorded: Recorded = recordingLog();
    const jobs: BackgroundJobs = new BackgroundJobs(recorded.log);
    await jobs.run("Scheduler", async () => {
      throw new Error("boom");
    });
    expect(recorded.lines).toContain("error Scheduler: boom");

    let finish: () => void = () => {};
    void jobs.run("Publish", () => new Promise<void>((resolve) => (finish = resolve)));
    let idle: boolean = false;
    void jobs.idle().then(() => (idle = true));
    await vi.advanceTimersByTimeAsync(0);
    expect(idle).toBe(false);
    finish();
    await vi.advanceTimersByTimeAsync(0);
    expect(idle).toBe(true);
  });
});

describe("graceful shutdown", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  function deps(recorded: Recorded, pending: Promise<void>[], calls: string[]): ShutdownDeps {
    return {
      server: { close: () => void calls.push("close") },
      log: recorded.log,
      stopJobs: () => calls.push("stopJobs"),
      pending: () => pending,
      exit: (code) => calls.push(`exit ${code}`),
      timeoutMs: 25_000,
    };
  }

  it("stops timers, closes the server, waits for in-flight work, flushes the log, then exits 0", async () => {
    const recorded: Recorded = recordingLog();
    const calls: string[] = [];
    let finish: () => void = () => {};
    const publishing: Promise<void> = new Promise<void>((resolve) => (finish = resolve));
    const done: Promise<void> = shutdown("SIGTERM", deps(recorded, [publishing], calls));
    await vi.advanceTimersByTimeAsync(1_000);
    expect(calls).toEqual(["stopJobs", "close"]);
    expect(recorded.flushed).toBe(0);
    finish();
    await done;
    expect(calls).toEqual(["stopJobs", "close", "exit 0"]);
    expect(recorded.flushed).toBe(1);
  });

  it("gives up waiting after the timeout and exits 1", async () => {
    const recorded: Recorded = recordingLog();
    const calls: string[] = [];
    const stuck: Promise<void> = new Promise<void>(() => {});
    const done: Promise<void> = shutdown("SIGINT", deps(recorded, [stuck], calls));
    await vi.advanceTimersByTimeAsync(24_999);
    expect(calls).not.toContain("exit 1");
    await vi.advanceTimersByTimeAsync(1);
    await done;
    expect(calls).toEqual(["stopJobs", "close", "exit 1"]);
    expect(recorded.flushed).toBe(1);
    expect(recorded.lines.some((line) => line.startsWith("warn Shutdown"))).toBe(true);
  });

  it("does not wait for a failed job", async () => {
    const recorded: Recorded = recordingLog();
    const calls: string[] = [];
    await shutdown("SIGTERM", deps(recorded, [Promise.reject(new Error("x"))], calls));
    expect(calls.at(-1)).toBe("exit 0");
  });
});
