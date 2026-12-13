import { PublicationStatus } from "../valueobject/publication-status";
import { DomainError } from "../../../shared/domain/valueobject/domain-error";
import type { Publication } from "../entity/publication";
import type { PublicationRepo } from "../port/publication-repo";
import type { ResultRepo } from "../../../studio";
import { checkPost, type Issue } from "./post-rules";

/** Finds a post and checks it. Shared by PostsService (editing) and PublishingService (sending). */
export class PostLookup {
  constructor(private publicationRepo: PublicationRepo, private resultRepo: ResultRepo) {}

  async require(id: string): Promise<Publication> {
    const p = await this.publicationRepo.find(id);
    if (!p) throw new DomainError("Post not found", "not_found");
    return p;
  }

  /** Only drafts and failed posts can change. */
  async requireEditable(id: string): Promise<Publication> {
    const p = await this.require(id);
    if (!["draft", "failed"].includes(p.status)) throw new DomainError(`This post is ${p.status}`, "conflict");
    return p;
  }

  /** The rules of post-rules.ts applied to this post, its images and the posts already published. */
  async check(id: string): Promise<Issue[]> {
    const p = await this.require(id);
    const [byId, pubs] = await Promise.all([this.resultRepo.findMany(p.resultIds), this.publicationRepo.list()]);
    const images = p.resultIds.map((rid) => byId.get(rid) ?? null);
    const published = pubs.filter((x) => x.id !== p.id && x.status === PublicationStatus.PUBLISHED);
    return checkPost(p, images, new Set(published.flatMap((x) => x.resultIds)));
  }
}
