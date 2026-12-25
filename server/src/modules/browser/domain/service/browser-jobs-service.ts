import type { BrowserJob } from "@/modules/browser/domain/entity/browser-job";
import type { BrowserJobRepo } from "@/modules/browser/domain/port/browser-job-repo";
import type { BrowserJobs } from "@/modules/browser/domain/port/browser-jobs";
import type { BrowserMedia } from "@/modules/browser/domain/valueobject/browser-media";
import type { BrowserOrder } from "@/modules/browser/domain/valueobject/browser-order";
import type { BrowserOutput } from "@/modules/browser/domain/valueobject/browser-output";
import type { BrowserPicture } from "@/modules/browser/domain/valueobject/browser-picture";
import type { BrowserStatus } from "@/modules/browser/domain/valueobject/browser-status";
import type { Clock } from "@/modules/shared/domain/port/clock";
import type { MediaStore } from "@/modules/shared/domain/port/media-store";
import { newId } from "@/modules/shared/domain/util/utils";
import { DomainError } from "@/modules/shared/domain/valueobject/domain-error";
import { UPLOAD_TYPES } from "@/modules/shared/domain/valueobject/media-item";
import { ProviderError } from "@/modules/shared/domain/valueobject/provider-error";
import type { BrowserLinkService } from "./browser-link-service";
import { browserProblem } from "./browser-problem";
import { requestKeyOf } from "./request-key";
import { staleJobs } from "./stale-jobs";

/** Pictures are ready within a minute, videos later. Few questions: D1 allows a request only so many queries. */
const pauseAfter = (waitedMs: number): number => (waitedMs < 60_000 ? 5_000 : 15_000);

/** Orders work from the user's browser and waits for it. */
export class BrowserJobsService implements BrowserJobs {
  constructor(
    private browserJobRepo: BrowserJobRepo,
    private browserLinkService: BrowserLinkService,
    private mediaStore: MediaStore,
    private clock: Clock,
    private wait: (ms: number) => Promise<void>,
  ) {}

  async connected(): Promise<boolean> {
    return (await this.browserLinkService.status()).connected;
  }

  async check(service: string): Promise<string> {
    const { usedToday, dailyLimit }: BrowserStatus = await this.ready(service);
    return `${service} tab connected, ${usedToday} of ${dailyLimit} jobs used in 24 hours`;
  }

  async make(order: BrowserOrder): Promise<BrowserMedia> {
    await this.browserJobRepo.fail(staleJobs(this.clock.now()), this.clock.now());
    const requestKey: string = await requestKeyOf(order);
    // Whoever gave up waiting and asks again gets the job it already has, instead of paying twice.
    const job: BrowserJob = (await this.browserJobRepo.findOpen(requestKey)) ?? (await this.add(order, requestKey));
    return this.result(job.id, order);
  }

  private async ready(service: string): Promise<BrowserStatus> {
    const status: BrowserStatus = await this.browserLinkService.status();
    const problem: string | null = browserProblem(status, service);
    if (problem !== null) throw new DomainError(problem, "unavailable");
    return status;
  }

  private async add(order: BrowserOrder, requestKey: string): Promise<BrowserJob> {
    await this.ready(order.service);
    const id: string = newId();
    const pictures: BrowserPicture[] = await Promise.all(
      order.pictures.map(async ({ bytes, mimeType, name }, index) => {
        const file: string = `frames/browser-${id}-${index}.${UPLOAD_TYPES[mimeType] ?? "jpg"}`;
        await this.mediaStore.put(file, bytes);
        return { file, name, mimeType };
      }),
    );
    const job: BrowserJob = {
      id,
      requestKey,
      kind: order.kind,
      prompt: order.prompt,
      tall: order.tall,
      pictures,
      status: "queued",
      error: null,
      output: null,
      createdAt: this.clock.now(),
    };
    if (await this.browserJobRepo.add(job)) return job;
    await this.discard(job);
    const same: BrowserJob | null = await this.browserJobRepo.findOpen(requestKey);
    if (!same) throw new DomainError("This is being made already. Try again in a moment.", "conflict");
    return same;
  }

  private async result(id: string, { service, timeoutMs }: BrowserOrder): Promise<BrowserMedia> {
    const start: number = this.clock.now();
    for (;;) {
      const job: BrowserJob | null = await this.browserJobRepo.find(id);
      if (job?.status === "done" && job.output) return this.take(job, job.output, service);
      if (!job || (job.status !== "queued" && job.status !== "running"))
        throw new ProviderError(job?.error ?? "This result was already used.", service);
      const waited: number = this.clock.now() - start;
      if (waited >= timeoutMs) return this.giveUp(job, service);
      await this.wait(Math.min(pauseAfter(waited), timeoutMs - waited));
    }
  }

  /** Read first: when the app stops half way, the same order still finds the file. */
  private async take(job: BrowserJob, output: BrowserOutput, service: string): Promise<BrowserMedia> {
    const { file, ...rest } = output;
    let bytes: Uint8Array;
    try {
      bytes = await this.mediaStore.read(file);
    } catch {
      const error: string = "The finished file was deleted. Try again to make a new one.";
      await this.browserJobRepo.move("done", { ...job, status: "failed", error }, this.clock.now());
      throw new ProviderError(error, service);
    }
    await this.browserJobRepo.move("done", { ...job, status: "taken" }, this.clock.now());
    await this.mediaStore.remove(file).catch(() => undefined); // else pruned with the temporary files
    return { ...rest, bytes };
  }

  /** Takes back a job that has not started. One that has goes on: the same order again gets its result. */
  private async giveUp(job: BrowserJob, service: string): Promise<never> {
    if (await this.browserJobRepo.move("queued", { ...job, status: "cancelled" }, this.clock.now())) {
      await this.discard(job);
      throw new DomainError(`${service} did not start in time. Look at its tab, then try again.`, "unavailable");
    }
    throw new ProviderError("It took too long. Try again: a result that is still coming is not made twice.", service);
  }

  private async discard({ pictures }: BrowserJob): Promise<void> {
    await Promise.allSettled(pictures.map(({ file }) => this.mediaStore.remove(file)));
  }
}
