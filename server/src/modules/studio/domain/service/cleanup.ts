import { CandidateStatus } from "../valueobject/candidate-status";
import { ResultStatus } from "../valueobject/result-status";
import { PublicationStatus } from "../../../publishing";
import type { CandidateRepo } from "../port/candidate-repo";
import type { Clock } from "../../../shared/domain/port/clock";
import type { Log } from "../../../shared/domain/port/logger";
import type { MediaStore } from "../../../shared/domain/port/media-store";
import type { PublicationRepo } from "../../../publishing";
import type { ResultRepo } from "../port/result-repo";
import { quietLog } from "../../../shared/domain/port/logger";
import { DAY } from "../../../trends";

/** Deletes Flow images nobody needs any more, so the disk (Mac) or R2 (Cloudflare) does not fill up. */
export class CleanupService {
  /** Days a discarded image is kept, in case it was a mistake. */
  static KEEP_DAYS = 7;
  constructor(
    private resultRepo: ResultRepo,
    private candidateRepo: CandidateRepo,
    private publicationRepo: PublicationRepo,
    private mediaStore: MediaStore,
    private clock: Clock,
  ) {}

  /** Discarded images (or images of a discarded idea) older than KEEP_DAYS, unless a post uses them. */
  async discardedImages(log: Log = quietLog): Promise<number> {
    const before = this.clock.now() - CleanupService.KEEP_DAYS * DAY;
    const [all, ideas, pubs] = await Promise.all([this.resultRepo.list(), this.candidateRepo.list(), this.publicationRepo.list()]);
    const goneIdeas = new Set(ideas.filter((c) => c.status === CandidateStatus.DISCARDED).map((c) => c.id));
    const used = new Set(pubs.flatMap((p) => p.resultIds));
    const goneResults = all.filter((r) => (r.status === ResultStatus.DISCARDED || goneIdeas.has(r.candidateId)) && !used.has(r.id) && (r.statusAt ?? r.createdAt) <= before);
    if (goneResults.length) {
      await Promise.allSettled(goneResults.map((r) => this.mediaStore.remove(r.file)));
      await this.resultRepo.removeMany(goneResults.map((r) => r.id));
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
    const before = this.clock.now() - maxAgeDays * DAY;
    const [all, pubs] = await Promise.all([this.resultRepo.list(), this.publicationRepo.list()]);
    const waiting = new Set(pubs.filter((p) => p.status !== PublicationStatus.PUBLISHED).flatMap((p) => p.resultIds));
    const stale = all.filter((r) => r.createdAt <= before && !waiting.has(r.id));
    if (stale.length) {
      await Promise.allSettled(stale.map((r) => this.mediaStore.remove(r.file)));
      await this.resultRepo.removeMany(stale.map((r) => r.id));
      log.info(`Cleanup: deleted ${stale.length} Flow image(s) older than ${maxAgeDays} days`);
    }
    return stale.length;
  }
}
