import { PublicationStatus } from "@/modules/publishing/domain/valueobject/publication-status";
import { DomainError } from "@/modules/shared/domain/valueobject/domain-error";
import type { Publication } from "@/modules/publishing/domain/entity/publication";
import type { PublicationRepo } from "@/modules/publishing/domain/port/publication-repo";
import type { ResultRepo, FlowResult } from "@/modules/studio";
import type { Publisher } from "@/modules/publishing/domain/port/publisher";
import type { Issue } from "@/modules/publishing/domain/valueobject/issue";
import { checkPost } from "./post-rules";

/** Finds a post and checks it. Shared by PostsService (editing) and PublishingService (sending). */
export class PostLookup {
  constructor(
    private publicationRepo: PublicationRepo,
    private resultRepo: ResultRepo,
    private publishers: readonly Publisher[],
  ) {}

  async require(id: string): Promise<Publication> {
    const publication: Publication | null = await this.publicationRepo.find(id);
    if (!publication) throw new DomainError("Post not found", "not_found");
    return publication;
  }

  /** Only drafts and failed posts can change. */
  async requireEditable(id: string): Promise<Publication> {
    const publication: Publication = await this.require(id);
    if (!["draft", "failed"].includes(publication.status))
      throw new DomainError(`This post is ${publication.status}`, "conflict");
    return publication;
  }

  /** The rules of post-rules.ts applied to this post, its images and the posts already published. */
  async check(id: string): Promise<Issue[]> {
    const publication: Publication = await this.require(id);
    const [byId, publishedAssetIds] = await Promise.all([
      this.resultRepo.findMany(publication.resultIds),
      this.publicationRepo.assetIds({ status: PublicationStatus.PUBLISHED, exceptPublicationId: publication.id }),
    ]);
    const images: (FlowResult | null)[] = publication.resultIds.map((resultId) => byId.get(resultId) ?? null);
    return [
      ...checkPost(publication, images, publishedAssetIds, this.publishers),
      ...(await this.connectionIssues(publication)),
    ];
  }

  /** Networks this post still has to go to that no connected account can reach. */
  private async connectionIssues(publication: Publication): Promise<Issue[]> {
    const issues: Issue[] = [];
    for (const platform of publication.platforms) {
      if (publication.results.some((result) => result.platform === platform && result.ok)) continue;
      const publisher: Publisher | undefined = this.publishers.find((candidate) => candidate.platform === platform);
      if (publisher && (await publisher.ready())) continue;
      const name: string = publisher?.name ?? platform.charAt(0).toUpperCase() + platform.slice(1);
      issues.push({
        level: "error",
        text: `${name} is not connected. Connect it in Settings → Integrations, or take it off this post.`,
      });
    }
    return issues;
  }
}
