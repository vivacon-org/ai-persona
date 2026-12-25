import type { BrowserJob } from "@/modules/browser/domain/entity/browser-job";
import type { BrowserJobRepo } from "@/modules/browser/domain/port/browser-job-repo";
import type { BrowserLinkRepo } from "@/modules/browser/domain/port/browser-link-repo";
import type { BrowserOutput } from "@/modules/browser/domain/valueobject/browser-output";
import { BROWSER_RULES } from "@/modules/browser/domain/valueobject/browser-rules";
import type { BrowserStatus } from "@/modules/browser/domain/valueobject/browser-status";
import type { WorkerJob } from "@/modules/browser/domain/valueobject/worker-job";
import type { Clock } from "@/modules/shared/domain/port/clock";
import type { MediaStore } from "@/modules/shared/domain/port/media-store";
import { toBase64 } from "@/modules/shared/domain/util/base64";
import { DomainError } from "@/modules/shared/domain/valueobject/domain-error";
import { UPLOAD_TYPES } from "@/modules/shared/domain/valueobject/media-item";
import type { BrowserLinkService } from "./browser-link-service";
import { staleJobs } from "./stale-jobs";

/** What the extension may do: take the persona's jobs one after another, and hand in what they made. */
export class BrowserWorkerService {
  constructor(
    private browserJobRepo: BrowserJobRepo,
    private browserLinkRepo: BrowserLinkRepo,
    private browserLinkService: BrowserLinkService,
    private mediaStore: MediaStore,
    private clock: Clock,
    private wait: (ms: number) => Promise<void>,
  ) {}

  /** The next job for this tab, or null when none came for a while. */
  async claim(worker: string, signal?: AbortSignal): Promise<WorkerJob | null> {
    const start: number = this.clock.now();
    await this.browserLinkRepo.seen(start);
    await this.browserJobRepo.fail(
      [
        // A tab that asks for work is not doing any: it was reloaded, or the answer with its job never arrived.
        {
          status: "running",
          worker,
          error: "The tab was reloaded and lost this job. Look there whether the result is ready.",
        },
        ...staleJobs(start),
      ],
      start,
    );
    while (!signal?.aborted) {
      const job: BrowserJob | null = await this.browserJobRepo.claim(worker, this.clock.now());
      if (job) return this.handOver(job);
      if (this.clock.now() - start >= BROWSER_RULES.claimMs) break;
      await this.wait(BROWSER_RULES.claimEveryMs);
    }
    return null;
  }

  async finish(id: string, bytes: Uint8Array, output: Omit<BrowserOutput, "file">): Promise<void> {
    const job: BrowserJob = await this.running(id);
    const extension: string | undefined = UPLOAD_TYPES[output.mimeType];
    if (!extension || !output.mimeType.startsWith(`${job.kind}/`))
      throw new DomainError(`Not ${job.kind === "image" ? "a picture" : "a video"}: ${output.mimeType}`);
    const file: string = `frames/browser-${id}.${extension}`;
    await this.mediaStore.put(file, bytes);
    if (
      !(await this.browserJobRepo.move(
        "running",
        { ...job, status: "done", output: { ...output, file } },
        this.clock.now(),
      ))
    ) {
      await this.mediaStore.remove(file);
      throw notRunning();
    }
    await this.discard(job);
  }

  async fail(id: string, error: string): Promise<void> {
    const job: BrowserJob = await this.running(id);
    await this.browserJobRepo.move("running", { ...job, status: "failed", error }, this.clock.now());
    await this.discard(job);
  }

  /** The service asked for a person: nothing starts until the user looked at it, and waiting jobs are given back. */
  async pause(reason: string): Promise<BrowserStatus> {
    await this.browserLinkRepo.pause(reason);
    await this.browserJobRepo.fail([{ status: "queued", error: `Paused: ${reason}` }], this.clock.now());
    return this.status();
  }

  async resume(): Promise<BrowserStatus> {
    await this.browserLinkRepo.pause(null);
    return this.status();
  }

  status(): Promise<BrowserStatus> {
    return this.browserLinkService.status();
  }

  private async handOver(job: BrowserJob): Promise<WorkerJob | null> {
    const { id, kind, prompt, tall } = job;
    try {
      const files: WorkerJob["files"] = await Promise.all(
        job.pictures.map(async ({ file, name, mimeType }) => ({
          name,
          mimeType,
          data: toBase64(await this.mediaStore.read(file)),
        })),
      );
      return { id, kind, prompt, tall, files };
    } catch {
      await this.fail(id, "A picture for this job was deleted. Try again.");
      return null;
    }
  }

  private async running(id: string): Promise<BrowserJob> {
    const job: BrowserJob | null = await this.browserJobRepo.find(id);
    if (job?.status !== "running") throw notRunning();
    return job;
  }

  private async discard({ pictures }: BrowserJob): Promise<void> {
    await Promise.allSettled(pictures.map(({ file }) => this.mediaStore.remove(file)));
  }
}

function notRunning(): DomainError {
  return new DomainError("This job is not running.", "conflict");
}
