import { DomainError } from "@/modules/shared/domain/valueobject/domain-error";
import { PublicationFormat } from "@/modules/publishing/domain/valueobject/publication-format";
import { PublicationStatus } from "@/modules/publishing/domain/valueobject/publication-status";
import type { Publication } from "@/modules/publishing/domain/entity/publication";
import { ResultStatus } from "@/modules/studio";
import { hashtagsIn, normalizeName } from "@/modules/shared/domain/valueobject/instagram-name";
import { newId, stripUndefined } from "@/modules/shared/domain/valueobject/utils";
import type { AiWriter, CandidateRepo, ResultRepo } from "@/modules/studio";
import type { Clock } from "@/modules/shared/domain/port/clock";
import type { PersonaProvider } from "@/modules/shared/domain/port/persona-provider";
import type { PostRepo } from "@/modules/trends";
import type { PublicationRepo } from "@/modules/publishing/domain/port/publication-repo";
import { LIMITS, cleanDraft, type Issue } from "./post-rules";
import type { PostLookup } from "./post-lookup";
import type { PublicationPatch } from "@/modules/publishing/domain/valueobject/publication-patch";

/** Post drafts: make, edit, fill the caption, check, delete. Sending them is PublishingService. */
export class PostsService {
  constructor(
    private publicationRepo: PublicationRepo,
    private resultRepo: ResultRepo,
    private candidateRepo: CandidateRepo,
    private postRepo: PostRepo,
    private aiWriter: AiWriter,
    private personaProvider: PersonaProvider,
    private clock: Clock,
    private postLookupService: PostLookup,
  ) {}

  list() {
    return this.publicationRepo.list();
  }

  check(id: string): Promise<Issue[]> {
    return this.postLookupService.check(id);
  }

  async create(resultIds: string[]): Promise<Publication> {
    await this.checkImages(resultIds);
    const now: number = this.clock.now();
    const draft: import("@/modules/studio").PostDraft | null = (await this.sourceOf(resultIds))?.idea?.draft ?? null; // written with the prompt: no extra AI call
    const publication: Publication = {
      id: newId(),
      resultIds,
      caption: draft?.caption ?? "",
      hashtags: draft?.hashtags ?? [],
      altText: draft?.altText ?? "",
      locationId: null,
      collaborators: [],
      platforms: ["instagram"],
      mode: "manual",
      scheduledAt: null,
      status: PublicationStatus.DRAFT,
      results: [],
      publishedAt: null,
      createdAt: now,
      updatedAt: now,
    };
    await this.publicationRepo.save(publication);
    return publication;
  }

  async update(id: string, patch: PublicationPatch): Promise<Publication> {
    const publication: Publication = await this.postLookupService.requireEditable(id);
    if (patch.resultIds) await this.checkImages(patch.resultIds);
    if (patch.format != null && !Object.values(PublicationFormat).includes(patch.format))
      throw new DomainError("Invalid post format.");
    const hashtags: string[] | undefined = patch.hashtags?.map((tag) => normalizeName("hashtag", tag)).filter(Boolean);
    const { format: patchFormat, hashtags: _ignored, ...restPatch }: PublicationPatch = patch;
    const format: PublicationFormat | undefined =
      patchFormat === null ? undefined : (patchFormat ?? publication.format);
    const updated: Publication = {
      ...publication,
      ...stripUndefined({ ...restPatch, ...(hashtags ? { hashtags: [...new Set(hashtags)] } : {}) }),
      ...(format !== undefined ? { format } : {}),
      collaborators:
        patch.collaborators?.map((account) => normalizeName("account", account)).filter(Boolean) ??
        publication.collaborators,
      updatedAt: this.clock.now(),
    };
    if (patchFormat === null) delete updated.format;
    if (updated.caption.length > LIMITS.caption) throw new DomainError(`Caption is over ${LIMITS.caption} characters`);
    if (updated.hashtags.length > LIMITS.hashtags) throw new DomainError(`Max ${LIMITS.hashtags} hashtags`);
    if (updated.collaborators.length > 3) throw new DomainError("Max 3 collaborators");
    if (!(await this.publicationRepo.saveIfUnchanged(publication, updated)))
      throw new DomainError("This post changed while you were editing it.", "conflict");
    return updated;
  }

  /** A new AI draft of caption, hashtags and alt text (one Gemini call). Only when you ask for a new one. */
  async draftCaption(id: string, note = ""): Promise<Publication> {
    const publication: Publication = await this.postLookupService.requireEditable(id);
    const source: {
      candidate: import("@/modules/studio").Candidate;
      idea: import("@/modules/studio").Idea | null;
    } | null = await this.sourceOf(publication.resultIds);
    const draft: import("@/modules/studio").PostDraft = cleanDraft(
      await this.aiWriter.caption(source?.idea?.brief ?? null, note, await this.personaProvider.profile()),
    );
    return this.update(id, draft);
  }

  /** Fills caption, hashtags and alt text without calling AI: "draft" = the one written with the prompt, "original" = the trend post's caption. */
  async fill(id: string, from: "draft" | "original"): Promise<Publication> {
    const publication: Publication = await this.postLookupService.requireEditable(id);
    const source: {
      candidate: import("@/modules/studio").Candidate;
      idea: import("@/modules/studio").Idea | null;
    } | null = await this.sourceOf(publication.resultIds);
    if (from === "draft") {
      if (!source?.idea?.draft)
        throw new DomainError("No AI draft yet: write the prompt first, or ask for a new AI caption");
      return this.update(id, source.idea.draft);
    }
    const post: import("@/modules/trends").Post | null = source
      ? await this.postRepo.find(source.candidate.postId)
      : null;
    if (!post) throw new DomainError("The original post is gone (posts older than 30 days are removed)");
    const hashtags: string[] = [...new Set(hashtagsIn(post.caption))].slice(0, LIMITS.hashtags);
    const caption: string = post.caption
      .replace(/#[\p{L}\p{N}_]+/gu, "")
      .replace(/[ \t]+\n/g, "\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
    return this.update(id, { caption: caption.slice(0, LIMITS.caption), hashtags });
  }

  /** The candidate and the prompt behind the first image of a post. */
  private async sourceOf(resultIds: string[]) {
    const first: import("@/modules/studio").FlowResult | null = resultIds[0]
      ? await this.resultRepo.find(resultIds[0])
      : null;
    const candidate: import("@/modules/studio").Candidate | null = first?.candidateId
      ? await this.candidateRepo.find(first.candidateId)
      : null;
    if (!first || !candidate) return null;
    const idea: import("@/modules/studio").Idea | null =
      candidate.ideas[first.mediaIndex ?? candidate.mediaIndex] ?? candidate.ideas.find((entry) => entry) ?? null;
    return { candidate, idea };
  }

  async remove(id: string) {
    const publication: Publication = await this.postLookupService.require(id);
    if (publication.status === PublicationStatus.PUBLISHING)
      throw new DomainError("Cannot discard while publishing is in progress", "conflict");
    await this.publicationRepo.remove(id);
  }

  private async checkImages(ids: string[]) {
    if (!ids.length || ids.length > LIMITS.images) throw new DomainError(`Choose 1 to ${LIMITS.images} images`);
    if (new Set(ids).size !== ids.length) throw new DomainError("An image is in the list twice");
    const byId: Map<string, import("@/modules/studio").FlowResult> = await this.resultRepo.findMany(ids);
    for (const id of ids) {
      const result: import("@/modules/studio").FlowResult | undefined = byId.get(id);
      if (!result || result.status !== ResultStatus.GOOD) throw new DomainError("Only approved images can be posted");
    }
  }
}
