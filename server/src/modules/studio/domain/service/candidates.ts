import { CandidateStatus } from "@/modules/studio/domain/valueobject/candidate-status";
import type { Candidate } from "@/modules/studio/domain/entity/candidate";
import { DomainError } from "@/modules/shared/domain/valueobject/domain-error";
import { QuotaExhausted } from "@/modules/shared/domain/valueobject/quota-exhausted";
import {
  MAX_UPLOAD_BYTES,
  imageUrlOf,
  isVideoFile,
  UPLOAD_TYPES,
  type MediaItem,
} from "@/modules/shared/domain/valueobject/media-item";
import { ResultStatus } from "@/modules/studio/domain/valueobject/result-status";
import type { FlowResult } from "@/modules/studio/domain/entity/flow-result";
import { promptKindOf } from "@/modules/studio/domain/valueobject/brief";
import type { AiWriter } from "@/modules/studio/domain/port/ai-writer";
import type { CandidateRepo } from "@/modules/studio/domain/port/candidate-repo";
import { DAY, type Clock } from "@/modules/shared/domain/port/clock";
import { newId } from "@/modules/shared/domain/util/utils";
import type { MediaStore } from "@/modules/shared/domain/port/media-store";
import type { CharacterProvider } from "@/modules/shared/domain/port/character-provider";
import { PostStatus, type PostRepo, type Post } from "@/modules/trends";
import type { PublicationUsage } from "@/modules/studio/domain/port/publication-usage";
import type { ResultRepo } from "@/modules/studio/domain/port/result-repo";
import { flowPrompt } from "./prompt";
import { cleanDraft } from "@/modules/studio/domain/valueobject/post-draft";
import type { PostRefresher } from "@/modules/studio/domain/port/post-refresher";
import type { PromptKind, Brief, PostDraft, Idea } from "@/modules/studio/index";
import type { CandidateView } from "@/modules/studio/domain/valueobject/candidate-view";
import { errorMessage } from "@/modules/shared/domain/util/error-message";
import {
  presetNote,
  type GeneratedImage,
  type CharacterLibraryService,
  type CharacterRenderService,
  type StylePreset,
} from "@/modules/character";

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

  /** Stores one raw-byte reference video frame (uploaded by the browser before writePrompt). */
  async addFrame(id: string, mediaIndex: number, frame: number, bytes: Uint8Array): Promise<{ key: string }> {
    const candidate: Candidate = await this.require(id);
    if (mediaIndex < 0 || mediaIndex >= candidate.media.length) throw new DomainError("No image with that number");
    if (!Number.isInteger(frame) || frame < 0 || frame >= 10) throw new DomainError("Invalid frame index");
    if (bytes.length > MAX_UPLOAD_BYTES) throw new DomainError("Frame is too large");
    const key: string = `frames/${candidate.id}/${mediaIndex}/${frame}.jpg`;
    await this.mediaStore.put(key, bytes);
    return { key };
  }

  /** Writes the prompt for the image/video shown now (one AI call, also gives the post draft). Other images keep their own prompt. */
  async writePrompt(
    id: string,
    note = "",
    opts: { frameCount?: number; durationSec?: number; presetId?: string | null } = {},
  ): Promise<Candidate> {
    let candidate: Candidate = await this.require(id);
    // A style preset from the Persona tab: the brief keeps the idea of the reference, dressed and staged in that style.
    const preset: StylePreset | null =
      opts.presetId && this.characterLibraryService
        ? await this.characterLibraryService.findPreset(opts.presetId)
        : null;
    const index: number = candidate.mediaIndex;
    const kind: PromptKind = promptKindOf(candidate.media[index]); // a Reel gets a video prompt
    const post: Post | null = await this.postRepo.find(candidate.postId);
    const frameCount: number = kind === "video" ? Math.min(Math.max(Math.trunc(opts.frameCount ?? 0), 0), 10) : 0;
    const frameKeys: string[] = Array.from(
      { length: frameCount },
      (_, frameIndex) => `frames/${candidate.id}/${index}/${frameIndex}.jpg`,
    );
    try {
      const frames: Uint8Array<ArrayBufferLike>[] = frameKeys.length
        ? (await Promise.all(frameKeys.map((frameKey) => this.mediaStore.read(frameKey).catch(() => null)))).filter(
            (bytes): bytes is Uint8Array => !!bytes?.length,
          )
        : [];
      let mediaInput: Uint8Array | Uint8Array[];
      if (frames.length > 0) {
        mediaInput = frames;
      } else {
        const fetched: { image: Uint8Array; candidate: Candidate } = await this.imageOf(candidate, index);
        candidate = fetched.candidate;
        mediaInput = fetched.image;
      }
      const recent: string[] = await this.recentLooks(candidate.id);
      const durationNote: string =
        opts.durationSec && opts.durationSec > 0 ? `Reference video duration: ~${Math.round(opts.durationSec)}s.` : "";
      const { brief, draft }: { brief: Brief; draft: PostDraft } = await this.aiWriter.brief(
        mediaInput,
        [
          note,
          preset ? presetNote(preset) : "",
          durationNote,
          post ? `Original caption: ${post.caption.slice(0, 300)}` : "",
          recent.length
            ? `Recent posts already used these, so choose a clearly different outfit and setting:\n${recent.join("\n")}`
            : "",
        ]
          .filter(Boolean)
          .join("\n"),
        await this.characterProvider.profile(),
        kind,
      );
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
      if (frameKeys.length) await Promise.allSettled(frameKeys.map((frameKey) => this.mediaStore.remove(frameKey)));
    }
  }

  /** Variety guard: outfit and setting of prompts written in the last 14 days (other candidates), so posts do not look alike. */
  private async recentLooks(exceptId: string): Promise<string[]> {
    const since: number = this.clock.now() - 14 * DAY;
    return (await this.candidateRepo.list())
      .filter((candidate) => candidate.id !== exceptId && candidate.status !== CandidateStatus.DISCARDED)
      .flatMap((candidate) =>
        candidate.ideas.filter((idea): idea is NonNullable<typeof idea> => !!idea && idea.at >= since),
      )
      .sort((a, b) => b.at - a.at)
      .slice(0, 6)
      .map((idea) => `- outfit: ${idea.brief.outfit.slice(0, 80)}; setting: ${idea.brief.setting.slice(0, 80)}`);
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
        "unavailable",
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

  async discard(id: string): Promise<void> {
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
    if (post && post.status === "picked") await this.postRepo.save({ ...post, status: "new" });
  }

  /** Saves an image or video uploaded directly from Posts (no Studio idea required). */
  async addDirectResult(
    bytes: Uint8Array,
    ext: string,
    size: { width?: number; height?: number } = {},
  ): Promise<FlowResult> {
    if (!["png", "jpg", "jpeg", "webp", "mp4", "mov"].includes(ext))
      throw new DomainError("Use PNG, JPG or WEBP images, or MP4 or MOV videos");
    if (bytes.length > MAX_UPLOAD_BYTES)
      throw new DomainError(`The file is ${(bytes.length / 1024 / 1024).toFixed(1)} MB: 25 MB at most`);
    const id: `${string}-${string}-${string}-${string}-${string}` = newId();
    const file: string = await this.mediaStore.put(`results/${id}.${ext === "jpeg" ? "jpg" : ext}`, bytes);
    const result: FlowResult = {
      id,
      candidateId: null,
      mediaIndex: null,
      file,
      status: ResultStatus.GOOD,
      createdAt: this.clock.now(),
      width: size.width ?? null,
      height: size.height ?? null,
      bytes: bytes.length,
    };
    await this.resultRepo.save(result);
    return result;
  }

  /** Saves an image made in Flow. */
  async addResult(
    candidateId: string,
    bytes: Uint8Array,
    ext: string,
    size: { width?: number; height?: number } = {},
  ): Promise<FlowResult> {
    const candidate: Candidate = await this.require(candidateId);
    if (!["png", "jpg", "jpeg", "webp", "mp4", "mov"].includes(ext))
      throw new DomainError("Use PNG, JPG or WEBP images, or MP4 or MOV videos");
    if (bytes.length > MAX_UPLOAD_BYTES)
      throw new DomainError(`The file is ${(bytes.length / 1024 / 1024).toFixed(1)} MB: 25 MB at most`);
    const id: `${string}-${string}-${string}-${string}-${string}` = newId();
    const file: string = await this.mediaStore.put(`results/${id}.${ext === "jpeg" ? "jpg" : ext}`, bytes);
    const result: FlowResult = {
      id,
      candidateId: candidate.id,
      mediaIndex: candidate.mediaIndex,
      file,
      status: ResultStatus.PENDING,
      createdAt: this.clock.now(),
      width: size.width ?? null,
      height: size.height ?? null,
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
    opts: { prompt?: string; width?: number; height?: number; presetId?: string | null; direction?: string } = {},
  ): Promise<FlowResult> {
    if (!this.characterRenderService)
      throw new DomainError("Connect an image AI in Settings → Connections first.", "unavailable");
    const candidate: Candidate = await this.require(id);
    const idea: Idea | null | undefined = candidate.ideas[candidate.mediaIndex];
    const scene: string = (opts.prompt ?? idea?.prompt ?? "").trim();
    if (!scene) throw new DomainError("Write the prompt in Step 1 first");
    await this.mediaStore.requireRoom?.();
    const generated: GeneratedImage = await this.characterRenderService.render({
      scene,
      // Not chosen here: the preset the prompt was written with.
      presetId: opts.presetId === undefined ? (idea?.presetId ?? null) : opts.presetId,
      ...(opts.direction !== undefined ? { direction: opts.direction } : {}),
      ...(opts.width !== undefined ? { width: opts.width } : {}),
      ...(opts.height !== undefined ? { height: opts.height } : {}),
    });
    const ext: string =
      generated.mimeType === "image/jpeg" ? "jpg" : generated.mimeType === "image/webp" ? "webp" : "png";
    return this.addResult(candidate.id, generated.bytes, ext, {
      width: generated.width,
      height: generated.height,
    });
  }

  private async require(id: string) {
    const candidate: Candidate | null = await this.candidateRepo.find(id);
    if (!candidate) throw new DomainError("Candidate not found", "not_found");
    return candidate;
  }
}

// ---------- Publishing ----------
