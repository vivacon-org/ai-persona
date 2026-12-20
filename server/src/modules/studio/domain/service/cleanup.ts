import { CandidateStatus } from "@/modules/studio/domain/valueobject/candidate-status";
import { ResultStatus } from "@/modules/studio/domain/valueobject/result-status";
import type { CandidateRepo } from "@/modules/studio/domain/port/candidate-repo";
import { DAY, type Clock } from "@/modules/shared/domain/port/clock";
import type { Log } from "@/modules/shared/domain/port/logger";
import type { MediaStore } from "@/modules/shared/domain/port/media-store";
import type { PublicationUsage } from "@/modules/studio/domain/port/publication-usage";
import type { ResultRepo } from "@/modules/studio/domain/port/result-repo";
import { quietLog } from "@/modules/shared/domain/port/logger";

/** Deletes Flow images nobody needs any more, so the disk (Mac) or R2 (Cloudflare) does not fill up. */
export class CleanupService {
  /** Days a discarded image is kept, in case it was a mistake. */
  static KEEP_DAYS: number = 7;
  constructor(
    private resultRepo: ResultRepo,
    private candidateRepo: CandidateRepo,
    private publicationUsage: PublicationUsage,
    private mediaStore: MediaStore,
    private clock: Clock,
  ) {}

  /** Discarded images (or images of a discarded idea) older than KEEP_DAYS, unless a post uses them. */
  async discardedImages(log: Log = quietLog): Promise<number> {
    const before: number = this.clock.now() - CleanupService.KEEP_DAYS * DAY;
    const [all, ideas, used]: [
      import("@/modules/studio/index").FlowResult[],
      import("@/modules/studio/index").Candidate[],
      Set<string>,
    ] = await Promise.all([this.resultRepo.list(), this.candidateRepo.list(), this.publicationUsage.usedResultIds()]);
    const goneIdeas: Set<string> = new Set(
      ideas.filter((candidate) => candidate.status === CandidateStatus.DISCARDED).map((candidate) => candidate.id),
    );
    const goneResults: import("@/modules/studio/index").FlowResult[] = all.filter(
      (result) =>
        (result.status === ResultStatus.DISCARDED ||
          (result.candidateId !== null && goneIdeas.has(result.candidateId))) &&
        !used.has(result.id) &&
        (result.statusAt ?? result.createdAt) <= before,
    );
    if (goneResults.length) {
      await Promise.allSettled(goneResults.map((result) => this.mediaStore.remove(result.file)));
      await this.resultRepo.removeMany(goneResults.map((result) => result.id));
      log.info(`Cleanup: deleted ${goneResults.length} discarded Flow image(s)`);
    }
    return goneResults.length;
  }

  /**
   * For a small store (KV, 1 GB): every Flow image older than maxAgeDays, file and row, whatever its status, unless a post that
   * is not published yet (draft, scheduled, publishing, failed) still needs it. Published posts lose their copy: Instagram and
   * Facebook keep their own, and the app already shows a post whose image row is gone.
   */
  async staleImages(maxAgeDays: number, log: Log = quietLog): Promise<number> {
    const before: number = this.clock.now() - maxAgeDays * DAY;
    const [all, waiting]: [import("@/modules/studio/index").FlowResult[], Set<string>] = await Promise.all([
      this.resultRepo.list(),
      this.publicationUsage.pendingResultIds(),
    ]);
    const stale: import("@/modules/studio/index").FlowResult[] = all.filter(
      (result) => result.createdAt <= before && !waiting.has(result.id),
    );
    if (stale.length) {
      await Promise.allSettled(stale.map((result) => this.mediaStore.remove(result.file)));
      await this.resultRepo.removeMany(stale.map((result) => result.id));
      log.info(`Cleanup: deleted ${stale.length} Flow image(s) older than ${maxAgeDays} days`);
    }
    return stale.length;
  }
}
