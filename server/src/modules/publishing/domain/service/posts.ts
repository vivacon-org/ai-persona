import { DomainError } from "@/modules/shared/domain/valueobject/domain-error";
import { PublicationFormat } from "@/modules/publishing/domain/valueobject/publication-format";
import { PublicationStatus } from "@/modules/publishing/domain/valueobject/publication-status";
import type { Publication } from "@/modules/publishing/domain/entity/publication";
import { ResultStatus } from "@/modules/studio";
import { hashtagsIn, normalizeName } from "@/modules/shared/domain/util/instagram-name-utils";
import { newId, stripUndefined } from "@/modules/shared/domain/util/utils";
import type {
  AiWriter,
  CandidateRepo,
  CaptionMedia,
  ResultRepo,
  PostDraft,
  Candidate,
  Idea,
  FlowResult,
} from "@/modules/studio";
import type { Clock } from "@/modules/shared/domain/port/clock";
import type { MediaStore } from "@/modules/shared/domain/port/media-store";
import { isVideoFile } from "@/modules/shared/domain/valueobject/media-item";
import type { CharacterProvider } from "@/modules/shared/domain/port/character-provider";
import type { PostRepo, Post } from "@/modules/trends";
import type { PublicationRepo } from "@/modules/publishing/domain/port/publication-repo";
import type { Publisher } from "@/modules/publishing/domain/port/publisher";
import type { Issue } from "@/modules/publishing/domain/valueobject/issue";
import type { Platform } from "@/modules/publishing/domain/valueobject/platform";
import type { PlatformResult } from "@/modules/publishing/domain/valueobject/platform-result";
import {
  needsDisclosure,
  offerCaptionNote,
  OfferKind,
  withDisclosure,
  type Offer,
  type OffersService,
} from "@/modules/offers";
import { LIMITS, cleanDraft, takesPost } from "./post-rules";
import { publicationFormatOf } from "./publication-format-resolver";
import type { PostLookup } from "./post-lookup";
import type { PublicationPatch } from "@/modules/publishing/domain/valueobject/publication-patch";

/** Post drafts: make, edit, fill the caption, check, delete. Sending them is PublishingService. */
export type PostsServiceDeps = {
  publicationRepo: PublicationRepo;
  resultRepo: ResultRepo;
  candidateRepo: CandidateRepo;
  postRepo: PostRepo;
  aiWriter: AiWriter;
  characterProvider: CharacterProvider;
  clock: Clock;
  postLookupService: PostLookup;
  /** The networks a post can go to. */
  publishers: readonly Publisher[];
  mediaStore: MediaStore;
  offersService: OffersService;
};

export class PostsService {
  private readonly publicationRepo: PublicationRepo;
  private readonly resultRepo: ResultRepo;
  private readonly candidateRepo: CandidateRepo;
  private readonly postRepo: PostRepo;
  private readonly aiWriter: AiWriter;
  private readonly characterProvider: CharacterProvider;
  private readonly clock: Clock;
  private readonly postLookupService: PostLookup;
  private readonly publishers: readonly Publisher[];
  private readonly mediaStore: MediaStore;
  private readonly offersService: OffersService;

  constructor(deps: PostsServiceDeps) {
    this.publicationRepo = deps.publicationRepo;
    this.resultRepo = deps.resultRepo;
    this.candidateRepo = deps.candidateRepo;
    this.postRepo = deps.postRepo;
    this.aiWriter = deps.aiWriter;
    this.characterProvider = deps.characterProvider;
    this.clock = deps.clock;
    this.postLookupService = deps.postLookupService;
    this.publishers = deps.publishers;
    this.mediaStore = deps.mediaStore;
    this.offersService = deps.offersService;
  }

  list(): Promise<Publication[]> {
    return this.publicationRepo.list();
  }

  check(id: string): Promise<Issue[]> {
    return this.postLookupService.check(id);
  }

  /** wanted: the networks to post on, as far as they take these files; empty for all. Left out: the first that does. */
  async create(resultIds: string[], wanted?: readonly Platform[]): Promise<Publication> {
    await this.checkImages(resultIds);
    const now: number = this.clock.now();
    const draft: PostDraft | null = (await this.sourceOf(resultIds))?.idea?.draft ?? null; // written with the prompt: no extra AI call
    const publication: Publication = {
      id: newId(),
      resultIds,
      caption: draft?.caption ?? "",
      hashtags: draft?.hashtags ?? [],
      altText: draft?.altText ?? "",
      locationId: null,
      collaborators: [],
      aiLabel: true,
      paidPartnership: false,
      offerId: null,
      platforms: await this.platformsFor(resultIds, wanted),
      mode: "manual",
      scheduledAt: null,
      status: PublicationStatus.DRAFT,
      results: [],
      publishedAt: null,
      createdAt: now,
      updatedAt: now,
      version: 0,
    };
    await this.publicationRepo.save(publication);
    return publication;
  }

  async update(id: string, patch: PublicationPatch): Promise<Publication> {
    const publication: Publication = await this.postLookupService.requireEditable(id);
    if (patch.resultIds) await this.checkImages(patch.resultIds);
    if (patch.format != null && !Object.values(PublicationFormat).includes(patch.format))
      throw new DomainError("Invalid post format.");
    const unknown: Platform | undefined = patch.platforms?.find(
      (platform) =>
        !publication.platforms.includes(platform) && !this.publishers.some((one) => one.platform === platform),
    );
    if (unknown !== undefined) throw new DomainError("This network cannot be published to.");
    const hashtags: string[] | undefined = patch.hashtags?.map((tag) => normalizeName("hashtag", tag)).filter(Boolean);
    const { format: patchFormat, hashtags: _ignored, ...restPatch }: PublicationPatch = patch;
    const format: PublicationFormat | undefined =
      patchFormat === null ? undefined : (patchFormat ?? publication.format);
    const updated: Publication = {
      ...publication,
      ...stripUndefined({ ...restPatch, ...(hashtags ? { hashtags: [...new Set(hashtags)] } : {}) }),
      ...(patch.platforms ? choosePlatforms(publication, patch.platforms) : {}),
      ...(format !== undefined ? { format } : {}),
      collaborators:
        patch.collaborators?.map((account) => normalizeName("account", account)).filter(Boolean) ??
        publication.collaborators,
      updatedAt: this.clock.now(),
    };
    if (patchFormat === null) delete updated.format;
    if (updated.offerId !== publication.offerId && updated.offerId !== null) {
      // Chosen now: the post starts with the labels its kind of offer needs. The user can still change them.
      const offer: Offer = await this.offersService.require(updated.offerId);
      if (needsDisclosure(offer)) updated.caption = withDisclosure(updated.caption, LIMITS.caption);
      if (offer.kind === OfferKind.SPONSORED) updated.paidPartnership = true;
    }
    if (updated.caption.length > LIMITS.caption) throw new DomainError(`Caption is over ${LIMITS.caption} characters`);
    if (updated.hashtags.length > LIMITS.hashtags) throw new DomainError(`Max ${LIMITS.hashtags} hashtags`);
    if (updated.collaborators.length > 3) throw new DomainError("Max 3 collaborators");
    const saved: Publication | null = await this.publicationRepo.saveIfUnchanged(publication, updated);
    if (!saved) throw new DomainError("This post changed while you were editing it.", "conflict");
    return saved;
  }

  /** A new AI draft of caption, hashtags and alt text (one AI call). Only when you ask for a new one. */
  async draftCaption(id: string, note = ""): Promise<Publication> {
    const publication: Publication = await this.postLookupService.requireEditable(id);
    const source: {
      candidate: Candidate;
      idea: Idea | null;
    } | null = await this.sourceOf(publication.resultIds);
    const offer: Offer | null = publication.offerId ? await this.offersService.find(publication.offerId) : null;
    const draft: PostDraft = cleanDraft(
      await this.aiWriter.caption(
        source?.idea?.brief ?? null,
        [note, offer ? offerCaptionNote(offer) : ""].filter(Boolean).join("\n\n"),
        await this.characterProvider.profile(),
        source?.idea ? undefined : await this.firstMedia(publication),
      ),
    );
    // The AI is told to say that it is an ad; this makes sure of it.
    if (offer && needsDisclosure(offer)) draft.caption = withDisclosure(draft.caption, LIMITS.caption);
    return this.update(id, draft);
  }

  /** Fills caption, hashtags and alt text without calling AI: "draft" = the one written with the prompt, "original" = the trend post's caption. */
  async fill(id: string, from: "draft" | "original"): Promise<Publication> {
    const publication: Publication = await this.postLookupService.requireEditable(id);
    const source: {
      candidate: Candidate;
      idea: Idea | null;
    } | null = await this.sourceOf(publication.resultIds);
    if (from === "draft") {
      if (!source?.idea?.draft)
        throw new DomainError("No AI draft yet: write the prompt first, or ask for a new AI caption");
      return this.update(id, source.idea.draft);
    }
    const post: Post | null = source ? await this.postRepo.find(source.candidate.postId) : null;
    if (!post) throw new DomainError("The original post is gone (posts older than 30 days are removed)");
    const hashtags: string[] = [...new Set(hashtagsIn(post.caption))].slice(0, LIMITS.hashtags);
    const caption: string = post.caption
      .replace(/#[\p{L}\p{N}_]+/gu, "")
      .replace(/[ \t]+\n/g, "\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
    return this.update(id, { caption: caption.slice(0, LIMITS.caption), hashtags });
  }

  /** What the post shows, for the AI that writes its caption. */
  private async firstMedia({ resultIds }: Publication): Promise<CaptionMedia | undefined> {
    const first: FlowResult | null = resultIds[0] ? await this.resultRepo.find(resultIds[0]) : null;
    if (!first) return undefined;
    return { type: isVideoFile(first.file) ? "video" : "image", bytes: await this.mediaStore.read(first.file) };
  }

  /** The candidate and the prompt behind the first image of a post. */
  private async sourceOf(resultIds: string[]) {
    const first: FlowResult | null = resultIds[0] ? await this.resultRepo.find(resultIds[0]) : null;
    const candidate: Candidate | null = first?.candidateId ? await this.candidateRepo.find(first.candidateId) : null;
    if (!first || !candidate) return null;
    const idea: Idea | null =
      candidate.ideas[first.mediaIndex ?? candidate.mediaIndex] ?? candidate.ideas.find((entry) => entry) ?? null;
    return { candidate, idea };
  }

  async remove(id: string): Promise<void> {
    const publication: Publication = await this.postLookupService.require(id);
    if (publication.status === PublicationStatus.PUBLISHING)
      throw new DomainError("Cannot discard while publishing is in progress", "conflict");
    await this.publicationRepo.remove(id);
  }

  private async platformsFor(resultIds: string[], wanted?: readonly Platform[]): Promise<Platform[]> {
    const fitting: Platform[] = await this.fittingPlatforms(resultIds);
    const chosen: Platform[] = !wanted
      ? fitting.slice(0, 1)
      : fitting.filter((platform) => !wanted.length || wanted.includes(platform));
    if (chosen.length) return chosen;
    // The check of the post says what is wrong with these; the first one offered is for posting by hand.
    return wanted?.length ? [...wanted] : this.publishers.slice(0, 1).map(({ platform }) => platform);
  }

  /** The networks with a connected account that take a post of these files. */
  private async fittingPlatforms(resultIds: string[]): Promise<Platform[]> {
    const results: Map<string, FlowResult> = await this.resultRepo.findMany(resultIds);
    const files: string[] = resultIds.flatMap((id) => results.get(id)?.file ?? []);
    const format: PublicationFormat = publicationFormatOf({ resultIds }, files);
    const fitting: Publisher[] = this.publishers.filter((publisher) => takesPost(publisher, format, files));
    const ready: boolean[] = await Promise.all(fitting.map((publisher) => publisher.ready()));
    return fitting.filter((_, index) => ready[index]).map(({ platform }) => platform);
  }

  private async checkImages(ids: string[]) {
    if (!ids.length || ids.length > LIMITS.images) throw new DomainError(`Choose 1 to ${LIMITS.images} images`);
    if (new Set(ids).size !== ids.length) throw new DomainError("An image is in the list twice");
    const byId: Map<string, FlowResult> = await this.resultRepo.findMany(ids);
    for (const id of ids) {
      const result: FlowResult | undefined = byId.get(id);
      if (!result || result.status !== ResultStatus.GOOD) throw new DomainError("Only approved images can be posted");
    }
  }
}

/** A network that has the post, or may have it, stays on it. One that failed can be taken off, and its failure is forgotten. */
function choosePlatforms(publication: Publication, chosen: Platform[]): Pick<Publication, "platforms" | "results"> {
  const results: PlatformResult[] = publication.results.filter(
    (result) => result.ok || result.unconfirmed || chosen.includes(result.platform),
  );
  return { platforms: [...new Set([...chosen, ...results.map((result) => result.platform)])], results };
}
