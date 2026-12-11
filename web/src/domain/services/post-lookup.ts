import { PublicationStatus } from "../model";
import { DomainError, type Publication } from "../model";
import type { PublicationRepo, ResultRepo } from "../ports";
import { checkPost, type Issue } from "./post-rules";

/** Finds a post and checks it. Shared by PostsService (editing) and PublishingService (sending). */
export class PostLookup {
  constructor(private publications: PublicationRepo, private results: ResultRepo) {}

  async require(id: string): Promise<Publication> {
    const p = await this.publications.find(id);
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
    const [byId, pubs] = await Promise.all([this.results.findMany(p.resultIds), this.publications.list()]);
    const images = p.resultIds.map((rid) => byId.get(rid) ?? null);
    const published = pubs.filter((x) => x.id !== p.id && x.status === PublicationStatus.PUBLISHED);
    return checkPost(p, images, new Set(published.flatMap((x) => x.resultIds)));
  }
}
