import type { CandidateRepo, Clock, Log, MediaStore, PublicationRepo, ResultRepo } from "../ports";
import { quietLog } from "../ports";
import { DAY } from "./shared";

/** Deletes Flow images nobody needs any more, so the disk (Mac) or R2 (Cloudflare) does not fill up. */
export class CleanupService {
  /** Days a discarded image is kept, in case it was a mistake. */
  static KEEP_DAYS = 7;
  constructor(
    private results: ResultRepo,
    private candidates: CandidateRepo,
    private publications: PublicationRepo,
    private files: MediaStore,
    private clock: Clock,
  ) {}

  /** Discarded images (or images of a discarded idea) older than KEEP_DAYS, unless a post uses them. */
  async discardedImages(log: Log = quietLog): Promise<number> {
    const before = this.clock.now() - CleanupService.KEEP_DAYS * DAY;
    const [all, ideas, pubs] = await Promise.all([this.results.list(), this.candidates.list(), this.publications.list()]);
    const goneIdeas = new Set(ideas.filter((c) => c.status === "discarded").map((c) => c.id));
    const used = new Set(pubs.flatMap((p) => p.resultIds));
    let n = 0;
    for (const r of all) {
      const gone = r.status === "discarded" || goneIdeas.has(r.candidateId);
      if (!gone || used.has(r.id) || (r.statusAt ?? r.createdAt) > before) continue;
      await this.files.remove(r.file);
      await this.results.remove(r.id);
      n++;
    }
    if (n) log.info(`Cleanup: deleted ${n} discarded Flow image(s)`);
    return n;
  }
}
