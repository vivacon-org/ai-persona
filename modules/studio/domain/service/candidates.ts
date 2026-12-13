import { CandidateStatus } from "../valueobject/candidate-status";
import type { Candidate } from "../entity/candidate";
import { DomainError } from "../../../shared/domain/valueobject/domain-error";
import { QuotaExhausted } from "../../../shared/domain/valueobject/quota-exhausted";
import { MAX_UPLOAD_BYTES, imageUrlOf } from "../../../shared/domain/valueobject/media-item";
import { ResultStatus } from "../valueobject/result-status";
import type { FlowResult } from "../entity/flow-result";
import { promptKindOf } from "../valueobject/brief";
import type { Post } from "../../../trends";
import type { AiWriter } from "../port/ai-writer";
import type { CandidateRepo } from "../port/candidate-repo";
import type { Clock } from "../../../shared/domain/port/clock";
import type { MediaStore } from "../../../shared/domain/port/media-store";
import type { PersonaProvider } from "../../../shared/domain/port/persona-provider";
import type { PostRepo } from "../../../trends";
import type { PublicationRepo } from "../../../publishing";
import type { ResultRepo } from "../port/result-repo";
import { flowPrompt } from "./prompt";
import { cleanDraft } from "../../../publishing";
import { DAY, newId } from "../../../trends";
import type { PostRefresher } from "../port/post-refresher";

/** Studio: post ideas, their prompts (one per image) and the Flow images uploaded for them. */
export class CandidatesService {
  constructor(
    private candidateRepo: CandidateRepo,
    private postRepo: PostRepo,
    private resultRepo: ResultRepo,
    private mediaStore: MediaStore,
    private ai: AiWriter,
    private persona: PersonaProvider,
    private refresher: PostRefresher,
    private clock: Clock,
    private publicationRepo?: PublicationRepo,
  ) {}

  async list() {
    const all = (await this.candidateRepo.list()).filter((c) => c.status !== CandidateStatus.DISCARDED);
    if (!all.length) return [];
    const [results, postsById] = await Promise.all([
      this.resultRepo.list(),
      this.postRepo.findMany(all.map((c) => c.postId)),
    ]);
    return all.map((c) => ({
      ...c,
      post: postsById.get(c.postId) ?? null,
      results: results.filter((r) => r.candidateId === c.id && r.status !== ResultStatus.DISCARDED),
    }));
  }

  /** Stores one raw-byte reference video frame (uploaded by the browser before writePrompt). */
  async addFrame(id: string, mediaIndex: number, frame: number, bytes: Uint8Array): Promise<{ key: string }> {
    const c = await this.require(id);
    if (mediaIndex < 0 || mediaIndex >= c.media.length) throw new DomainError("No image with that number");
    if (!Number.isInteger(frame) || frame < 0 || frame >= 10) throw new DomainError("Invalid frame index");
    if (bytes.length > MAX_UPLOAD_BYTES) throw new DomainError("Frame is too large");
    const key = `frames/${c.id}/${mediaIndex}/${frame}.jpg`;
    await this.mediaStore.put(key, bytes);
    return { key };
  }

  /** Writes the prompt for the image/video shown now (one Gemini call, also gives the post draft). Other images keep their own prompt. */
  async writePrompt(id: string, note = "", opts: { frameCount?: number; durationSec?: number } = {}): Promise<Candidate> {
    let c = await this.require(id);
    const index = c.mediaIndex;
    const kind = promptKindOf(c.media[index]); // a Reel gets a video prompt
    const post = await this.postRepo.find(c.postId);
    const frameCount = kind === "video" ? Math.min(Math.max(Math.trunc(opts.frameCount ?? 0), 0), 10) : 0;
    const frameKeys = Array.from({ length: frameCount }, (_, i) => `frames/${c.id}/${index}/${i}.jpg`);
    try {
      const frames = frameKeys.length
        ? (await Promise.all(frameKeys.map((k) => this.mediaStore.read(k).catch(() => null)))).filter((b): b is Uint8Array => !!b?.length)
        : [];
      let mediaInput: Uint8Array | Uint8Array[];
      if (frames.length > 0) {
        mediaInput = frames;
      } else {
        const { image, candidate } = await this.imageOf(c, index);
        c = candidate;
        mediaInput = image;
      }
      const recent = await this.recentLooks(c.id);
      const durationNote = opts.durationSec && opts.durationSec > 0 ? `Reference video duration: ~${Math.round(opts.durationSec)}s.` : "";
      const { brief, draft } = await this.ai.brief(mediaInput, [
        note,
        durationNote,
        post ? `Original caption: ${post.caption.slice(0, 300)}` : "",
        recent.length ? `Recent posts already used these, so choose a clearly different outfit and setting:\n${recent.join("\n")}` : "",
      ].filter(Boolean).join("\n"), await this.persona.profile(), kind);
      const ideas = [...c.ideas];
      ideas[index] = { brief, kind, prompt: flowPrompt(brief, await this.persona.characterName(), kind), draft: cleanDraft(draft), at: this.clock.now() };
      const updated: Candidate = { ...c, ideas, status: c.status === CandidateStatus.DONE ? CandidateStatus.DONE : CandidateStatus.PROMPTED, error: null };
      await this.candidateRepo.save(updated);
      return updated;
    } catch (e) {
      const msg = e instanceof QuotaExhausted ? `AI quota used up: ${e.message}` : (e as Error).message;
      await this.candidateRepo.save({ ...c, error: msg });
      throw e;
    } finally {
      if (frameKeys.length) await Promise.allSettled(frameKeys.map((k) => this.mediaStore.remove(k)));
    }
  }

  /** Variety guard: outfit and setting of prompts written in the last 14 days (other candidates), so posts do not look alike. */
  private async recentLooks(exceptId: string): Promise<string[]> {
    const since = this.clock.now() - 14 * DAY;
    return (await this.candidateRepo.list())
      .filter((x) => x.id !== exceptId && x.status !== CandidateStatus.DISCARDED)
      .flatMap((x) => x.ideas.filter((i): i is NonNullable<typeof i> => !!i && i.at >= since))
      .sort((a, b) => b.at - a.at)
      .slice(0, 6)
      .map((i) => `- outfit: ${i.brief.outfit.slice(0, 80)}; setting: ${i.brief.setting.slice(0, 80)}`);
  }

  /** Downloads the image into memory only (never saved). When the Instagram link has expired, asks Meta for a fresh one. */
  private async imageOf(c: Candidate, index: number): Promise<{ image: Uint8Array; candidate: Candidate }> {
    const url = imageUrlOf(c.media[index]);
    if (url) {
      try {
        return { image: await this.mediaStore.fetchRemote(url), candidate: c };
      } catch {
        // expired link: refresh below
      }
    }
    const post = await this.refresher.refreshPost(c.postId);
    const fresh = post?.media[index] ? imageUrlOf(post.media[index]) : null;
    if (!post || !fresh) {
      throw new DomainError("The Instagram image link expired and Meta no longer lists this post. Open the original post instead.", "unavailable");
    }
    const updated = { ...c, media: post.media };
    await this.candidateRepo.save(updated);
    return { image: await this.mediaStore.fetchRemote(fresh), candidate: updated };
  }

  /** Switch the image shown (its own prompt comes with it), or edit the prompt of the image shown. */
  async update(id: string, patch: { mediaIndex?: number; prompt?: string }) {
    const c = await this.require(id);
    const mediaIndex = patch.mediaIndex ?? c.mediaIndex;
    if (mediaIndex < 0 || mediaIndex >= c.media.length) throw new DomainError("No image with that number");
    const ideas = [...c.ideas];
    const idea = ideas[mediaIndex];
    if (patch.prompt !== undefined) {
      if (!idea) throw new DomainError("Write the prompt for this image first");
      ideas[mediaIndex] = { ...idea, prompt: patch.prompt };
    }
    const updated = { ...c, mediaIndex, ideas };
    await this.candidateRepo.save(updated);
    return updated;
  }

  async discard(id: string) {
    const c = await this.require(id);
    if (this.publicationRepo) {
      const myResults = new Set((await this.resultRepo.list()).filter((r) => r.candidateId === c.id).map((r) => r.id));
      const pubs = await this.publicationRepo.list();
      if (pubs.some((p) => p.resultIds.some((rid) => myResults.has(rid)))) {
        throw new DomainError("This idea is in a post. Discard the post in Posts first.", "conflict");
      }
    }
    await this.candidateRepo.save({ ...c, status: "discarded" });
    const p = await this.postRepo.find(c.postId);
    if (p && p.status === "picked") await this.postRepo.save({ ...p, status: "new" });
  }

  /** Saves an image made in Flow. */
  async addResult(candidateId: string, bytes: Uint8Array, ext: string, size: { width?: number; height?: number } = {}): Promise<FlowResult> {
    const c = await this.require(candidateId);
    if (!["png", "jpg", "jpeg", "webp", "mp4", "mov"].includes(ext)) throw new DomainError("Use PNG, JPG or WEBP images, or MP4 or MOV videos");
    if (bytes.length > MAX_UPLOAD_BYTES) throw new DomainError(`The file is ${(bytes.length / 1024 / 1024).toFixed(1)} MB: 25 MB at most`);
    const id = newId();
    const file = await this.mediaStore.put(`results/${id}.${ext === "jpeg" ? "jpg" : ext}`, bytes);
    const r: FlowResult = {
      id, candidateId: c.id, mediaIndex: c.mediaIndex, file, status: ResultStatus.PENDING, createdAt: this.clock.now(),
      width: size.width ?? null, height: size.height ?? null, bytes: bytes.length,
    };
    await this.resultRepo.save(r);
    return r;
  }

  async listResults() {
    const all = await this.resultRepo.list();
    return all.filter((r) => r.status !== ResultStatus.DISCARDED);
  }

  /** "Approve" sends the image to Publish; discard hides it. */
  async setResult(id: string, status: FlowResult["status"]) {
    const r = await this.resultRepo.find(id);
    if (!r) throw new DomainError("Image not found", "not_found");
    if (status !== ResultStatus.GOOD && this.publicationRepo) {
      const pubs = await this.publicationRepo.list();
      if (pubs.some((p) => p.resultIds.includes(id))) {
        throw new DomainError("This image is in a post. Discard the post in Posts first.", "conflict");
      }
    }
    await this.resultRepo.save({ ...r, status, statusAt: this.clock.now() });
    if (status === ResultStatus.GOOD) {
      const c = await this.candidateRepo.find(r.candidateId);
      if (c && c.status !== CandidateStatus.DONE) await this.candidateRepo.save({ ...c, status: CandidateStatus.DONE });
    }
  }

  /** Permanently deletes an uploaded Flow image/video (if not used by any post). */
  async removeResult(id: string) {
    const r = await this.resultRepo.find(id);
    if (!r) throw new DomainError("Image not found", "not_found");
    if (this.publicationRepo) {
      const pubs = await this.publicationRepo.list();
      if (pubs.some((p) => p.resultIds.includes(id))) {
        throw new DomainError("This image is in a post. Discard the post in Posts first.", "conflict");
      }
    }
    await this.mediaStore.remove(r.file);
    await this.resultRepo.remove(id);
  }

  private async require(id: string) {
    const c = await this.candidateRepo.find(id);
    if (!c) throw new DomainError("Candidate not found", "not_found");
    return c;
  }
}

// ---------- Publishing ----------
