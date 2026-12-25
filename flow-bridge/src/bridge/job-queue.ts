import { createHash, randomUUID } from "node:crypto";
import type { BridgeStatus, JobOutput, JobRequest, JobStatus, JobView, WorkerJob } from "../protocol.ts";
import { BridgeError } from "./bridge-error.ts";
import type { OutputStore } from "./output-store.ts";

type Job = {
  id: string;
  caller: string;
  fingerprint: string;
  request: JobRequest;
  status: JobStatus;
  error: string | null;
  output: JobOutput | null;
  /** The caller has the file: the same request after this is a wish for a new one. */
  collected: boolean;
  createdAt: number;
  startedAt: number;
  /** The Flow tab that took it. */
  worker: string;
};

type Waiter = { worker: string; finish: (job: WorkerJob | null) => void };

export type JobQueueOptions = { dailyLimit: number; now?: () => number };

/** Longer than the extension waits for a video, so it only passes when the tab is gone. */
const LEASE_MS = 10 * 60_000;
/** The extension asks again every 20 seconds while it has nothing to do. */
const SEEN_MS = 75_000;
const KEEP_MS = 24 * 60 * 60_000;
const MAX_QUEUED = 20;

/**
 * Jobs for the one Flow tab, done one after another. A job that was started is never started again by itself: Flow may
 * already have taken credits for it.
 */
export class JobQueue {
  private readonly jobs: Map<string, Job> = new Map();
  private readonly waiters: Set<Waiter> = new Set();
  private readonly outputs: OutputStore;
  private readonly dailyLimit: number;
  private readonly now: () => number;
  private pausedFor: string | null = null;
  private seenAt = -Infinity;
  private day = "";
  private usedToday = 0;

  constructor(outputs: OutputStore, { dailyLimit, now = Date.now }: JobQueueOptions) {
    this.outputs = outputs;
    this.dailyLimit = dailyLimit;
    this.now = now;
  }

  async create(caller: string, request: JobRequest): Promise<JobView> {
    await this.tidy();
    const fingerprint = createHash("sha256").update(JSON.stringify(request)).digest("hex");
    // A caller that gave up waiting and asks again gets the job it already has, instead of paying twice.
    const same = [...this.jobs.values()].find(
      (job) =>
        job.caller === caller &&
        job.fingerprint === fingerprint &&
        !job.collected &&
        ["queued", "running", "done"].includes(job.status),
    );
    if (same) return view(same);
    const { paused, extension, queued } = this.status();
    if (paused)
      throw new BridgeError(503, `Paused: ${paused} Look at the Flow tab, then press Resume in the extension.`);
    if (!extension)
      throw new BridgeError(
        503,
        "No Flow tab is connected. Open Flow in Chrome and turn the extension on in that tab.",
      );
    if (queued >= MAX_QUEUED) throw new BridgeError(429, "Too many jobs are waiting. Try again later.");
    if (this.usedToday >= this.dailyLimit)
      throw new BridgeError(429, `The daily limit of ${this.dailyLimit} jobs is reached (FLOW_BRIDGE_DAILY_LIMIT).`);
    this.usedToday++;
    const job: Job = {
      id: randomUUID(),
      caller,
      fingerprint,
      request,
      status: "queued",
      error: null,
      output: null,
      collected: false,
      createdAt: this.now(),
      startedAt: 0,
      worker: "",
    };
    this.jobs.set(job.id, job);
    const [waiter] = this.waiters;
    if (waiter) waiter.finish(this.claim(waiter.worker));
    return view(job);
  }

  async find(caller: string, id: string): Promise<JobView> {
    await this.tidy();
    return view(this.owned(caller, id));
  }

  async collect(caller: string, id: string): Promise<{ bytes: Uint8Array; output: JobOutput }> {
    const job = this.owned(caller, id);
    if (job.status !== "done" || !job.output) throw new BridgeError(409, "This job has no file.");
    const bytes = await this.outputs.read(id);
    job.collected = true;
    return { bytes, output: job.output };
  }

  /** Only a job that has not started can be taken back. */
  cancel(caller: string, id: string): JobView {
    const job = this.owned(caller, id);
    if (job.status !== "queued") throw new BridgeError(409, "This job has already started.");
    job.status = "cancelled";
    this.usedToday = Math.max(0, this.usedToday - 1);
    return view(job);
  }

  /** The next job for this Flow tab, or null after `waitMs` without one. */
  async next(worker: string, waitMs: number, signal?: AbortSignal): Promise<WorkerJob | null> {
    await this.tidy();
    if (signal?.aborted) return null;
    this.seenAt = this.now();
    // A tab that asks for work is not doing any: it was reloaded, or the answer with its job never arrived.
    for (const job of this.jobs.values())
      if (job.status === "running" && job.worker === worker) {
        job.status = "failed";
        job.error = "The Flow tab was reloaded and lost this job. Look in Flow whether the result is there.";
      }
    const ready = this.claim(worker);
    if (ready || waitMs <= 0) return ready;
    return new Promise((resolve) => {
      const waiter: Waiter = {
        worker,
        finish: (job) => {
          clearTimeout(timer);
          signal?.removeEventListener("abort", stop);
          this.waiters.delete(waiter);
          resolve(job);
        },
      };
      const stop = (): void => waiter.finish(null);
      const timer = setTimeout(stop, waitMs);
      signal?.addEventListener("abort", stop);
      this.waiters.add(waiter);
    });
  }

  async finish(id: string, bytes: Uint8Array, output: Omit<JobOutput, "bytes">): Promise<void> {
    const job = this.started(id);
    await this.outputs.save(id, bytes);
    this.seenAt = this.now();
    job.output = { ...output, bytes: bytes.length };
    job.status = "done";
  }

  fail(id: string, message: string): void {
    const job = this.started(id);
    this.seenAt = this.now();
    job.status = "failed";
    job.error = message;
  }

  /** Flow asked for a person: nothing starts until the user looked at it, and waiting jobs are given back. */
  pause(reason: string): void {
    this.pausedFor = reason;
    for (const job of this.jobs.values())
      if (job.status === "queued") {
        job.status = "failed";
        job.error = `Paused: ${reason}`;
      }
  }

  resume(): void {
    this.pausedFor = null;
  }

  status(): BridgeStatus {
    this.startDay();
    const count = (status: JobStatus): number => [...this.jobs.values()].filter((job) => job.status === status).length;
    const running = count("running");
    return {
      extension: running > 0 || this.waiters.size > 0 || this.now() - this.seenAt < SEEN_MS,
      paused: this.pausedFor,
      queued: count("queued"),
      running,
      usedToday: this.usedToday,
      dailyLimit: this.dailyLimit,
    };
  }

  private claim(worker: string): WorkerJob | null {
    const jobs = [...this.jobs.values()];
    if (this.pausedFor || jobs.some((job) => job.status === "running")) return null;
    const job = jobs.find((candidate) => candidate.status === "queued");
    if (!job) return null;
    job.status = "running";
    job.startedAt = this.now();
    job.worker = worker;
    return { id: job.id, ...job.request };
  }

  private owned(caller: string, id: string): Job {
    const job = this.jobs.get(id);
    if (!job || job.caller !== caller) throw new BridgeError(404, "Unknown job.");
    return job;
  }

  private started(id: string): Job {
    const job = this.jobs.get(id);
    if (job?.status !== "running") throw new BridgeError(409, "This job is not running.");
    return job;
  }

  private startDay(): void {
    const today = new Date(this.now()).toDateString();
    if (today === this.day) return;
    this.day = today;
    this.usedToday = 0;
  }

  private async tidy(): Promise<void> {
    const now = this.now();
    for (const job of [...this.jobs.values()]) {
      if (job.status === "running" && now - job.startedAt > LEASE_MS) {
        job.status = "failed";
        job.error = "The Flow tab stopped answering. Look in Flow whether the result is there.";
      }
      if (job.status !== "running" && now - job.createdAt > KEEP_MS) {
        this.jobs.delete(job.id);
        await this.outputs.remove(job.id);
      }
    }
  }
}

function view({ id, request, status, error, output }: Job): JobView {
  return { id, kind: request.kind, status, error, output };
}
