import { CandidateStatus } from "@/modules/studio/domain/valueobject/candidate-status";
import type { Candidate } from "@/modules/studio/domain/entity/candidate";
import { DomainError } from "@/modules/shared/domain/valueobject/domain-error";
import { QuotaExhausted } from "@/modules/shared/domain/valueobject/quota-exhausted";
import {
  MAX_UPLOAD_BYTES,
  contentTypeOf,
  imageUrlOf,
  isVideoFile,
  UPLOAD_TYPES,
  type MediaItem,
} from "@/modules/shared/domain/valueobject/media-item";
import { ResultStatus } from "@/modules/studio/domain/valueobject/result-status";
import type { FlowResult } from "@/modules/studio/domain/entity/flow-result";
import { promptKindOf } from "@/modules/studio/domain/valueobject/brief";
import type { BriefGoal } from "@/modules/studio/domain/valueobject/brief-goal";
import type { BriefReference } from "@/modules/studio/domain/valueobject/brief-reference";
import type { AiWriter } from "@/modules/studio/domain/port/ai-writer";
import type { CandidateRepo } from "@/modules/studio/domain/port/candidate-repo";
import { DAY, type Clock } from "@/modules/shared/domain/port/clock";
import { quietLog, type Log } from "@/modules/shared/domain/port/logger";
import { newId } from "@/modules/shared/domain/util/utils";
import type { MediaStore } from "@/modules/shared/domain/port/media-store";
import type { CharacterProvider } from "@/modules/shared/domain/port/character-provider";
import { PostStatus, type PostRepo, type Post } from "@/modules/trends";
import type { PublicationUsage } from "@/modules/studio/domain/port/publication-usage";
import type { ResultRepo } from "@/modules/studio/domain/port/result-repo";
import { clipSeconds, firstFramePrompt, motionPrompt } from "./clip-prompt";
import { flowPrompt } from "./prompt";
import { cleanDraft } from "@/modules/studio/domain/valueobject/post-draft";
import type { VideoDownloader } from "@/modules/studio/domain/port/video-downloader";
import type { PostRefresher } from "@/modules/studio/domain/port/post-refresher";
import type { PromptKind, Brief, PostDraft, Idea } from "@/modules/studio/index";
import type { CandidateView } from "@/modules/studio/domain/valueobject/candidate-view";
import { errorMessage } from "@/modules/shared/domain/util/error-message";
import {
  presetNote,
  type GeneratedImage,
  type GeneratedVideo,
  type CharacterLibraryService,
  type CharacterRenderService,
  type ReferenceImage,
  type StylePreset,
} from "@/modules/character";

/** Largest Reel read into memory (a Worker has 128 MB for everything). */
const MAX_REFERENCE_VIDEO_BYTES: number = 40 * 1024 * 1024;

/** Studio: post ideas, their prompts (one per image) and the Flow images uploaded for them. */
export type CandidatesServiceDeps = {
  candidateRepo: CandidateRepo;
  postRepo: PostRepo;
  resultRepo: ResultRepo;
  mediaStore: MediaStore;
  aiWriter: AiWriter;
  characterProvider: CharacterProvider;
  postRefresher: PostRefresher;
  clock: Clock;
  publicationUsage?: PublicationUsage;
  /** Persona tab: image generation and style presets. Left out: no image model, prompts ignore presets. */
  characterRenderService?: CharacterRenderService | null;
  characterLibraryService?: CharacterLibraryService | null;
  /** Left out: Reels that the network does not share are read from their cover, unless the user adds the video. */
  videoDownloader?: VideoDownloader | null;
  log?: Log;
};

type MediaSize = { width?: number; height?: number };

type PictureOptions = {
  /** Left out: the preset the prompt was written with. Null: none. */
  presetId?: string | null;
  direction?: string;
  /** Another picture of the post than the one shown now. */
  mediaIndex?: number;
  /** A finished picture of the same carousel: outfit, place and light are taken from it. */
  sameShootAs?: string | null;
};

export class CandidatesService {
  private readonly candidateRepo: CandidateRepo;
  private readonly postRepo: PostRepo;
  private readonly resultRepo: ResultRepo;
  private readonly mediaStore: MediaStore;
  private readonly aiWriter: AiWriter;
  private readonly characterProvider: CharacterProvider;
  private readonly postRefresher: PostRefresher;
  private readonly clock: Clock;
  private readonly publicationUsage: PublicationUsage | undefined;
  private readonly characterRenderService: CharacterRenderService | null;
  private readonly characterLibraryService: CharacterLibraryService | null;
  private readonly videoDownloader: VideoDownloader | null;
  private readonly log: Log;

  constructor(deps: CandidatesServiceDeps) {
    this.candidateRepo = deps.candidateRepo;
    this.postRepo = deps.postRepo;
    this.resultRepo = deps.resultRepo;
    this.mediaStore = deps.mediaStore;
    this.aiWriter = deps.aiWriter;
    this.characterProvider = deps.characterProvider;
    this.postRefresher = deps.postRefresher;
    this.clock = deps.clock;
    this.publicationUsage = deps.publicationUsage;
    this.characterRenderService = deps.characterRenderService ?? null;
    this.characterLibraryService = deps.characterLibraryService ?? null;
    this.videoDownloader = deps.videoDownloader ?? null;
    this.log = deps.log ?? quietLog;
  }

  /** Moves a trend post to Candidates. Only the Instagram links are kept, no image files. */
  async pickFromPost(postId: string, mediaIndex = 0): Promise<Candidate> {
    const post: Post | null = await this.postRepo.find(postId);
    if (!post) throw new DomainError("Post not found", "not_found");
    if (post.status === PostStatus.PICKED) throw new DomainError("Already picked", "conflict");
    if (!post.media.length) throw new DomainError("This post has no image link. Fetch trends again and retry.");
    const candidate: Candidate = {
      id: newId(),
      postId,
      mediaIndex: Math.min(Math.max(0, mediaIndex), post.media.length - 1),
      media: post.media,
      ideas: post.media.map(() => null),
      status: CandidateStatus.WAITING,
      error: null,
      createdAt: this.clock.now(),
    };
    await this.candidateRepo.save(candidate);
    await this.postRepo.save({ ...post, status: PostStatus.PICKED });
    return candidate;
  }

  async list(): Promise<CandidateView[]> {
    const all: Candidate[] = (await this.candidateRepo.list()).filter(
      (candidate) => candidate.status !== CandidateStatus.DISCARDED,
    );
    if (!all.length) return [];
    const [results, postsById] = await Promise.all([
      this.resultRepo.listByCandidates(all.map((candidate) => candidate.id)),
      this.postRepo.findMany(all.map((candidate) => candidate.postId)),
    ]);
    const discarded: Set<string> = new Set();
    const visible: Map<string, FlowResult[]> = new Map();
    for (const result of results) {
      if (!result.candidateId) continue;
      if (result.status === ResultStatus.DISCARDED) {
        discarded.add(result.candidateId);
        continue;
      }
      const items: FlowResult[] = visible.get(result.candidateId) ?? [];
      items.push(result);
      visible.set(result.candidateId, items);
    }
    return all.map((candidate) => ({
      ...candidate,
      post: postsById.get(candidate.postId) ?? null,
      results: visible.get(candidate.id) ?? [],
      hasDiscardedResults: discarded.has(candidate.id),
    }));
  }

  /** Where a player finds the video of a trend post whose file the network does not share. Never stored: it expires. */
  async videoAddress(postId: string): Promise<string> {
    const post: Post | null = await this.postRepo.find(postId);
    if (!post) throw new DomainError("Post not found", "not_found");
    if (post.media.length !== 1 || post.media[0]?.type !== "VIDEO" || !this.videoDownloader?.handles(post.permalink))
      throw new DomainError("The video of this post cannot be shown here", "unavailable");
    return this.videoDownloader.locate(post.permalink);
  }

  /** Keeps a Reel's video the user added, until writePrompt has used it (Instagram does not share every file). */
  async addReferenceVideo(id: string, bytes: Uint8Array): Promise<{ key: string }> {
    const candidate: Candidate = await this.require(id);
    if (bytes.length > MAX_UPLOAD_BYTES) throw new DomainError("The video is over 25 MB");
    const key: string = `frames/${candidate.id}/${newId()}.mp4`; // the temporary folder: pruned after a day
    await this.mediaStore.put(key, bytes);
    return { key };
  }

  /** Writes the prompt for the image/video shown now (one AI call, also gives the post draft). Other images keep their own prompt. */
  async writePrompt(
    id: string,
    note = "",
    opts: {
      videoKey?: string;
      videoUrl?: string;
      presetId?: string | null;
      /** The post only gives the idea: the video of a Reel is not read, and the result differs from it. Left out: a remake. */
      original?: boolean;
      /** Another picture or video of the post than the one shown now. */
      mediaIndex?: number;
    } = {},
  ): Promise<Candidate> {
    let candidate: Candidate = await this.require(id);
    if (
      opts.videoKey &&
      (!opts.videoKey.startsWith(`frames/${candidate.id}/`) ||
        promptKindOf(candidate.media[candidate.mediaIndex]) !== "video")
    )
      throw new DomainError("This video does not belong to the Reel shown");
    if (opts.videoUrl && !/^https:\/\/\S{1,500}$/.test(opts.videoUrl))
      throw new DomainError("Paste the whole link of the video, starting with https://");
    if (opts.videoUrl && !opts.videoKey && !this.videoDownloader?.handles(opts.videoUrl))
      throw new DomainError("This link is not supported. Paste the link of a public Reel, or add the video file.");
    // A style preset from the Persona tab: the brief keeps the idea of the reference, dressed and staged in that style.
    const preset: StylePreset | null =
      opts.presetId && this.characterLibraryService
        ? await this.characterLibraryService.findPreset(opts.presetId)
        : null;
    const index: number = opts.mediaIndex ?? candidate.mediaIndex;
    const kind: PromptKind = promptKindOf(candidate.media[index]); // a Reel gets a video prompt
    const post: Post | null = await this.postRepo.find(candidate.postId);
    try {
      const found = await this.referenceOf(candidate, index, kind, opts);
      candidate = found.candidate;
      // A remake shows what the reference shows; an original is steered away from the last posts.
      const goal: BriefGoal = opts.original ? "original" : "remake";
      const recent: string[] = goal === "original" ? await this.recentLooks(candidate.id) : [];
      const written: { brief: Brief; draft: PostDraft } = await this.aiWriter.brief(
        found.reference,
        [
          note,
          preset ? presetNote(preset) : "",
          post ? `Original caption: ${post.caption.slice(0, 300)}` : "",
          recent.length
            ? `Recent posts already used these, so choose a clearly different outfit, setting and action:\n${recent.join("\n")}`
            : "",
        ]
          .filter(Boolean)
          .join("\n"),
        await this.characterProvider.profile(),
        goal,
      );
      const { draft } = written;
      const brief: Brief = {
        ...written.brief,
        ...(found.reference.type === "video" && opts.videoUrl && !opts.videoKey ? { videoUrl: opts.videoUrl } : {}),
      };
      const ideas: (Idea | null)[] = [...candidate.ideas];
      ideas[index] = {
        brief,
        kind,
        prompt: flowPrompt(brief, await this.characterProvider.characterName(), kind),
        draft: cleanDraft(draft),
        at: this.clock.now(),
        ...(preset ? { presetId: preset.id } : {}),
      };
      const updated: Candidate = {
        ...candidate,
        ideas,
        status: candidate.status === CandidateStatus.DONE ? CandidateStatus.DONE : CandidateStatus.PROMPTED,
        error: null,
      };
      await this.candidateRepo.save(updated);
      return updated;
    } catch (err) {
      const msg: string = err instanceof QuotaExhausted ? `AI quota used up: ${err.message}` : errorMessage(err);
      await this.candidateRepo.save({ ...candidate, error: msg });
      throw err;
    } finally {
      if (opts.videoKey) await this.mediaStore.remove(opts.videoKey).catch(() => undefined);
    }
  }

  /** What the AI looks at: the photo, or the whole Reel (the user's file or link first, then Meta's), else the Reel's cover. */
  private async referenceOf(
    candidate: Candidate,
    index: number,
    kind: PromptKind,
    { videoKey, videoUrl, original }: { videoKey?: string; videoUrl?: string; original?: boolean },
  ): Promise<{ reference: BriefReference; candidate: Candidate }> {
    if (videoKey) {
      const bytes: Uint8Array | null = await this.mediaStore.read(videoKey).catch(() => null);
      if (!bytes) throw new DomainError("The added video could not be read. Add it again.", "unavailable");
      return { reference: { type: "video", video: bytes }, candidate };
    }
    if (kind === "video" && videoUrl && this.videoDownloader) {
      const video: Uint8Array = await this.videoDownloader.download(videoUrl, MAX_REFERENCE_VIDEO_BYTES);
      return { reference: { type: "video", video }, candidate };
    }
    let current: Candidate = candidate;
    if (kind === "video" && !original) {
      const found = await this.videoOf(candidate, index);
      const video: Uint8Array | null = found.video ?? (await this.downloadOriginal(found.candidate));
      if (video) return { reference: { type: "video", video }, candidate: found.candidate };
      current = found.candidate;
    }
    const fetched = await this.imageOf(current, index);
    return {
      reference: { type: kind === "video" ? "cover" : "image", bytes: fetched.image },
      candidate: fetched.candidate,
    };
  }

  /** The Reel from its public page, when the network shares no file. Null: not possible, so the cover is used and Studio says so. */
  private async downloadOriginal(candidate: Candidate): Promise<Uint8Array | null> {
    const link: string | undefined = (await this.postRepo.find(candidate.postId))?.permalink;
    if (!link || candidate.media.length > 1 || !this.videoDownloader?.handles(link)) return null; // a carousel page has several
    try {
      return await this.videoDownloader.download(link, MAX_REFERENCE_VIDEO_BYTES);
    } catch (error) {
      this.log.warn(`Video of a trend post (its cover is used instead): ${errorMessage(error)}`);
      return null;
    }
  }

  /** Downloads the Reel into memory only (never saved), with a fresh link when the old one expired. Null: not shared by Meta. */
  private async videoOf(
    candidate: Candidate,
    index: number,
  ): Promise<{ video: Uint8Array | null; candidate: Candidate }> {
    const url: string | null = candidate.media[index]?.url ?? null;
    if (!url) return { video: null, candidate };
    const download = (link: string): Promise<Uint8Array | null> =>
      this.mediaStore.fetchRemote(link, MAX_REFERENCE_VIDEO_BYTES).catch(() => null);
    const video: Uint8Array | null = await download(url);
    if (video) return { video, candidate };
    const post: Post | null = await this.postRefresher.refreshPost(candidate.postId).catch(() => null);
    const fresh: string | null = post?.media[index]?.url ?? null;
    if (!post || !fresh) return { video: null, candidate };
    const updated: Candidate = { ...candidate, media: post.media };
    await this.candidateRepo.save(updated);
    return { video: await download(fresh), candidate: updated };
  }

  /** Variety guard: outfit, setting and action of prompts written in the last 14 days (other candidates), so posts do not look alike. */
  private async recentLooks(exceptId: string): Promise<string[]> {
    const since: number = this.clock.now() - 14 * DAY;
    return (await this.candidateRepo.list())
      .filter((candidate) => candidate.id !== exceptId && candidate.status !== CandidateStatus.DISCARDED)
      .flatMap((candidate) =>
        candidate.ideas.filter((idea): idea is NonNullable<typeof idea> => !!idea && idea.at >= since),
      )
      .sort((a, b) => b.at - a.at)
      .slice(0, 6)
      .map((idea) => {
        const action: string = idea.brief.action ? `; action: ${idea.brief.action.slice(0, 160)}` : "";
        return `- outfit: ${idea.brief.outfit.slice(0, 80)}; setting: ${idea.brief.setting.slice(0, 80)}${action}`;
      });
  }

  /** Downloads the image into memory only (never saved). When the Instagram link has expired, asks Meta for a fresh one. */
  private async imageOf(candidate: Candidate, index: number): Promise<{ image: Uint8Array; candidate: Candidate }> {
    const url: string | null = imageUrlOf(candidate.media[index]);
    if (url) {
      try {
        return { image: await this.mediaStore.fetchRemote(url), candidate };
      } catch {
        // expired link: refresh below
      }
    }
    const post: Post | null = await this.postRefresher.refreshPost(candidate.postId);
    const fresh: string | null = post?.media[index] ? imageUrlOf(post.media[index]) : null;
    if (!post || !fresh) {
      throw new DomainError(
        "The Instagram image link expired and Meta no longer lists this post. Open the original post instead.",
        "not_found",
      );
    }
    const updated: {
      media: MediaItem[];
      id: string;
      postId: string;
      mediaIndex: number;
      ideas: (Idea | null)[];
      status: `${CandidateStatus}`;
      error: string | null;
      createdAt: number;
    } = { ...candidate, media: post.media };
    await this.candidateRepo.save(updated);
    return { image: await this.mediaStore.fetchRemote(fresh), candidate: updated };
  }

  /** Switch the image shown (its own prompt comes with it), or edit the prompt of the image shown. */
  async update(id: string, patch: { mediaIndex?: number; prompt?: string }): Promise<Candidate> {
    const candidate: Candidate = await this.require(id);
    const mediaIndex: number = patch.mediaIndex ?? candidate.mediaIndex;
    if (mediaIndex < 0 || mediaIndex >= candidate.media.length) throw new DomainError("No image with that number");
    const ideas: (Idea | null)[] = [...candidate.ideas];
    const idea: Idea | null | undefined = ideas[mediaIndex];
    if (patch.prompt !== undefined) {
      if (!idea) throw new DomainError("Write the prompt for this image first");
      ideas[mediaIndex] = { ...idea, prompt: patch.prompt };
    }
    const updated: Candidate = { ...candidate, mediaIndex, ideas };
    await this.candidateRepo.save(updated);
    return updated;
  }

  /** The ideas written so far, one per picture or video of the post. */
  async ideas(id: string): Promise<(Idea | null)[]> {
    return (await this.require(id)).ideas;
  }

  /** The same for several candidates at once, by candidate. */
  async ideasOf(ids: readonly string[]): Promise<Map<string, (Idea | null)[]>> {
    return new Map((await this.candidateRepo.findMany(ids)).map(({ id, ideas }) => [id, ideas]));
  }

  /** The file of one result, the prompt it was made from, and which picture of the post its idea belongs to. */
  async resultOfIdea(id: string, resultId: string): Promise<{ file: string; prompt: string; mediaIndex: number }> {
    const candidate: Candidate = await this.require(id);
    const result: FlowResult | null = await this.resultRepo.find(resultId);
    const mediaIndex: number = result?.mediaIndex ?? candidate.mediaIndex;
    const idea: Idea | null | undefined = candidate.ideas[mediaIndex];
    if (!result || result.candidateId !== candidate.id || !idea) throw new DomainError("Image not found", "not_found");
    const { file } = result;
    // The idea of a Reel has two: one for its first frame, and one for the clip.
    const promptOf = isVideoFile(file) ? motionPrompt : firstFramePrompt;
    return { file, prompt: idea.kind === "video" ? promptOf(idea.brief) : idea.prompt, mediaIndex };
  }

  /** The trend post goes back to Trends, or with skipTrend is not suggested again. */
  async discard(id: string, { skipTrend = false }: { skipTrend?: boolean } = {}): Promise<void> {
    const candidate: Candidate = await this.require(id);
    if (this.publicationUsage) {
      const [results, usedIds] = await Promise.all([
        this.resultRepo.listByCandidates([candidate.id]),
        this.publicationUsage.usedResultIds(),
      ]);
      if (results.some((result) => usedIds.has(result.id))) {
        throw new DomainError("This idea is in a post. Discard the post in Posts first.", "conflict");
      }
    }
    await this.candidateRepo.save({ ...candidate, status: "discarded" });
    const post: Post | null = await this.postRepo.find(candidate.postId);
    if (post && post.status === PostStatus.PICKED)
      await this.postRepo.save({ ...post, status: skipTrend ? PostStatus.SKIPPED : PostStatus.NEW });
  }

  /** Saves an image or video uploaded directly from Posts (no Studio idea required). */
  async addDirectResult(bytes: Uint8Array, ext: string, size: MediaSize = {}): Promise<FlowResult> {
    return this.store(bytes, ext, size, { candidateId: null, mediaIndex: null, status: ResultStatus.GOOD });
  }

  /** Saves an image made in Flow. mediaIndex: the picture of the post it belongs to, when it is not the one shown now. */
  async addResult(
    candidateId: string,
    bytes: Uint8Array,
    ext: string,
    { mediaIndex, ...size }: MediaSize & { mediaIndex?: number } = {},
  ): Promise<FlowResult> {
    const candidate: Candidate = await this.require(candidateId);
    if (mediaIndex !== undefined && !candidate.media[mediaIndex]) throw new DomainError("No image with that number");
    return this.store(bytes, ext, size, {
      candidateId: candidate.id,
      mediaIndex: mediaIndex ?? candidate.mediaIndex,
      status: ResultStatus.PENDING,
    });
  }

  private async store(
    bytes: Uint8Array,
    ext: string,
    { width, height }: MediaSize,
    owner: Pick<FlowResult, "candidateId" | "mediaIndex" | "status">,
  ): Promise<FlowResult> {
    if (!["png", "jpg", "jpeg", "webp", "mp4", "mov"].includes(ext))
      throw new DomainError("Use PNG, JPG or WEBP images, or MP4 or MOV videos");
    if (bytes.length > MAX_UPLOAD_BYTES)
      throw new DomainError(`The file is ${(bytes.length / 1024 / 1024).toFixed(1)} MB: 25 MB at most`);
    const id: string = newId();
    const file: string = await this.mediaStore.put(`results/${id}.${ext === "jpeg" ? "jpg" : ext}`, bytes);
    const result: FlowResult = {
      ...owner,
      id,
      file,
      createdAt: this.clock.now(),
      width: width ?? null,
      height: height ?? null,
      bytes: bytes.length,
    };
    await this.resultRepo.save(result);
    return result;
  }

  async listResults(): Promise<FlowResult[]> {
    const all: FlowResult[] = await this.resultRepo.list();
    return all.filter((result) => result.status !== ResultStatus.DISCARDED);
  }

  /** "Approve" sends the image to Publish; discard hides it. */
  async setResult(id: string, status: FlowResult["status"]): Promise<void> {
    const result: FlowResult | null = await this.resultRepo.find(id);
    if (!result) throw new DomainError("Image not found", "not_found");
    if (status !== ResultStatus.GOOD && this.publicationUsage) {
      const usedIds: Set<string> = await this.publicationUsage.usedResultIds();
      if (usedIds.has(id)) {
        throw new DomainError("This image is in a post. Discard the post in Posts first.", "conflict");
      }
    }
    await this.resultRepo.save({ ...result, status, statusAt: this.clock.now() });
    if (status === ResultStatus.GOOD) {
      const candidate: Candidate | null = result.candidateId ? await this.candidateRepo.find(result.candidateId) : null;
      if (candidate && candidate.status !== CandidateStatus.DONE)
        await this.candidateRepo.save({ ...candidate, status: CandidateStatus.DONE });
    }
  }

  /** Permanently deletes an uploaded Flow image/video (if not used by any post). */
  async removeResult(id: string): Promise<void> {
    const result: FlowResult | null = await this.resultRepo.find(id);
    if (!result) throw new DomainError("Image not found", "not_found");
    if (this.publicationUsage) {
      const usedIds: Set<string> = await this.publicationUsage.usedResultIds();
      if (usedIds.has(id)) {
        throw new DomainError("This image is in a post. Discard the post in Posts first.", "conflict");
      }
    }
    await this.mediaStore.remove(result.file);
    await this.resultRepo.remove(id);
  }

  async studioResult(id: string, expectedFile: string): Promise<FlowResult> {
    const result: FlowResult | null = await this.resultRepo.find(id);
    if (!result?.candidateId || result.status === ResultStatus.DISCARDED)
      throw new DomainError("Studio result not found.", "not_found");
    if (result.file !== expectedFile) throw new DomainError("This media has changed. Reload Studio.", "conflict");
    return result;
  }

  async replaceResultMedia(id: string, expectedFile: string, bytes: Uint8Array, mime: string): Promise<void> {
    const result: FlowResult = await this.studioResult(id, expectedFile);
    const ext: string | undefined = UPLOAD_TYPES[mime];
    if (
      !ext ||
      isVideoFile(result.file) !== mime.startsWith("video/") ||
      !bytes.length ||
      bytes.length > MAX_UPLOAD_BYTES
    )
      throw new DomainError("Use a matching image or video up to 25 MB.", "invalid");
    // Media URLs are immutable. Keep the result ID and all publication links, but rotate its file key.
    const file: string = await this.mediaStore.put(`results/${newId()}.${ext}`, bytes);
    try {
      if (!(await this.resultRepo.replaceFile(id, result.file, file, bytes.length)))
        throw new DomainError("This media has changed. Reload Studio.", "conflict");
    } catch (error) {
      await this.mediaStore.remove(file);
      throw error;
    }
    await this.mediaStore.remove(result.file);
  }

  readMedia(key: string): Promise<Uint8Array> {
    return this.mediaStore.read(key);
  }

  /**
   * Generates an image with the image AI the user connected: the Step 1 prompt as the scene, plus what the Persona
   * tab holds: her pinned reference images, her look and the chosen style preset. Saved as a result to review, like a Flow upload.
   */
  async generateImage(
    id: string,
    { prompt, ...options }: PictureOptions & MediaSize & { prompt?: string } = {},
  ): Promise<FlowResult> {
    const candidate: Candidate = await this.require(id);
    const index: number = options.mediaIndex ?? candidate.mediaIndex;
    const scene: string = (prompt ?? candidate.ideas[index]?.prompt ?? "").trim();
    if (!scene) throw new DomainError("Write the prompt in Step 1 first");
    return this.renderPicture(candidate, index, scene, { ...sizeOfOriginal(candidate.ideas[index]), ...options });
  }

  /** The picture a Reel's clip starts from: her, in the first moment of the script. Cheap to look at and make again. */
  async generateFirstFrame(id: string, options: PictureOptions = {}): Promise<FlowResult> {
    const candidate: Candidate = await this.require(id);
    const index: number = options.mediaIndex ?? candidate.mediaIndex;
    const { brief }: Idea = videoIdeaOf(candidate, index);
    return this.renderPicture(candidate, index, firstFramePrompt(brief), { ...options, width: 1080, height: 1920 });
  }

  private async renderPicture(
    candidate: Candidate,
    index: number,
    scene: string,
    { presetId, direction, sameShootAs, width, height }: PictureOptions & MediaSize,
  ): Promise<FlowResult> {
    if (!this.characterRenderService)
      throw new DomainError("Connect an image AI in Settings → Connections first.", "unavailable");
    await this.mediaStore.requireRoom?.();
    const generated: GeneratedImage = await this.characterRenderService.render({
      scene,
      presetId: presetId === undefined ? (candidate.ideas[index]?.presetId ?? null) : presetId,
      ...(direction !== undefined ? { direction } : {}),
      ...(width !== undefined ? { width } : {}),
      ...(height !== undefined ? { height } : {}),
      ...(sameShootAs ? { sameShoot: await this.asReference(candidate, sameShootAs) } : {}),
    });
    return this.addGenerated(candidate.id, index, generated);
  }

  /** Brings a first frame to life: one take of the script, with sound. */
  async generateClip(id: string, frameId: string): Promise<FlowResult> {
    if (!this.characterRenderService)
      throw new DomainError("Connect a video AI in Settings → Connections first.", "unavailable");
    const candidate: Candidate = await this.require(id);
    const frame: FlowResult | null = await this.resultRepo.find(frameId);
    const index: number = frame?.mediaIndex ?? candidate.mediaIndex;
    const { brief }: Idea = videoIdeaOf(candidate, index);
    const firstFrame: ReferenceImage = await this.asReference(candidate, frameId);
    await this.mediaStore.requireRoom?.();
    const clip: GeneratedVideo = await this.characterRenderService.animate({
      prompt: motionPrompt(brief),
      firstFrame,
      seconds: clipSeconds(brief),
    });
    return this.addGenerated(candidate.id, index, clip);
  }

  private addGenerated(
    candidateId: string,
    mediaIndex: number,
    { bytes, mimeType, width, height }: GeneratedImage | GeneratedVideo,
  ): Promise<FlowResult> {
    return this.addResult(candidateId, bytes, UPLOAD_TYPES[mimeType] ?? "png", { width, height, mediaIndex });
  }

  /** A picture of this idea, for an AI that makes the next one from it. */
  private async asReference(candidate: Candidate, resultId: string): Promise<ReferenceImage> {
    const result: FlowResult | null = await this.resultRepo.find(resultId);
    if (!result || result.candidateId !== candidate.id || isVideoFile(result.file))
      throw new DomainError("Image not found", "not_found");
    return {
      bytes: await this.mediaStore.read(result.file),
      mimeType: contentTypeOf(result.file),
      name: result.file.split("/").pop() ?? result.id,
    };
  }

  private async require(id: string) {
    const candidate: Candidate | null = await this.candidateRepo.find(id);
    if (!candidate) throw new DomainError("Candidate not found", "not_found");
    return candidate;
  }
}

/** A remake has the shape of its reference, unless another size is asked for. */
function sizeOfOriginal(idea: Idea | null | undefined): MediaSize {
  if (!idea?.brief.remake) return {};
  return idea.kind === "video" ? { width: 1080, height: 1920 } : (idea.brief.size ?? {});
}

/** The script of one Reel of the post. */
function videoIdeaOf(candidate: Candidate, index: number): Idea {
  const idea: Idea | null | undefined = candidate.ideas[index];
  if (!idea) throw new DomainError("Write the prompt in Step 1 first");
  if (idea.kind !== "video") throw new DomainError("Only the idea of a Reel can become a video");
  return idea;
}
