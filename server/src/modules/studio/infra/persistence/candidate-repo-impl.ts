import type { MediaItem } from "@/modules/shared/domain/valueobject/media-item";
import type { Database, SqlRow, SqlValue } from "@/modules/shared/infra/persistence/model/database";
import { idList, IN_LIST } from "@/modules/shared/infra/persistence/sql-helpers";
import type { Candidate } from "@/modules/studio/domain/entity/candidate";
import type { CandidateRepo } from "@/modules/studio/domain/port/candidate-repo";
import type { Brief, PromptKind } from "@/modules/studio/domain/valueobject/brief";
import type { CandidateStatus } from "@/modules/studio/domain/valueobject/candidate-status";
import type { Idea } from "@/modules/studio/domain/valueobject/idea";
import type { PostDraft } from "@/modules/studio/domain/valueobject/post-draft";

const IDEA_JOIN_SELECT: string = `SELECT
  i.id,
  i.post_id,
  i.media_index AS active_media_index,
  i.status,
  i.error,
  i.created_at,
  s.media_index AS slide_index,
  s.media_type,
  s.url,
  s.thumbnail_url,
  s.prompt_kind,
  s.prompt,
  s.scene_description,
  s.post_copy_draft,
  s.generated_at,
  s.preset_id
FROM studio_ideas i
LEFT JOIN studio_idea_slides s ON s.persona_id = i.persona_id AND s.idea_id = i.id`;

export class CandidateRepoImpl implements CandidateRepo {
  constructor(
    private db: Database,
    private personaId: string,
  ) {}
  async find(id: string): Promise<Candidate | null> {
    const rows: SqlRow[] = await this.db.all(
      `${IDEA_JOIN_SELECT} WHERE i.persona_id = ? AND i.id = ? ORDER BY s.media_index`,
      this.personaId,
      id,
    );
    return groupCandidates(rows)[0] ?? null;
  }
  async findMany(ids: readonly string[]): Promise<Candidate[]> {
    if (!ids.length) return [];
    const rows: SqlRow[] = await this.db.all(
      `${IDEA_JOIN_SELECT} WHERE i.persona_id = ? AND i.id IN ${IN_LIST} ORDER BY i.id, s.media_index`,
      this.personaId,
      idList(ids),
    );
    return groupCandidates(rows);
  }
  async list(): Promise<Candidate[]> {
    const rows: SqlRow[] = await this.db.all(
      `${IDEA_JOIN_SELECT} WHERE i.persona_id = ? ORDER BY i.created_at DESC, i.id, s.media_index`,
      this.personaId,
    );
    return groupCandidates(rows);
  }
  async save(candidate: Candidate): Promise<void> {
    const media: MediaItem[] = candidate.media ?? [];
    const ideas: (Idea | null)[] = candidate.ideas ?? [];
    const statements: { sql: string; params: SqlValue[] }[] = [
      {
        sql: `INSERT OR REPLACE INTO studio_ideas (persona_id, id, post_id, media_index, status, error, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?)`,
        params: [
          this.personaId,
          candidate.id,
          candidate.postId,
          candidate.mediaIndex ?? 0,
          candidate.status,
          candidate.error ?? null,
          candidate.createdAt,
        ],
      },
      {
        sql: "DELETE FROM studio_idea_slides WHERE persona_id = ? AND idea_id = ?",
        params: [this.personaId, candidate.id],
      },
      ...media.map((item, index) => {
        const idea: Idea | null = ideas[index] ?? null;
        return {
          sql: `INSERT INTO studio_idea_slides (
            persona_id, idea_id, media_index, media_type, url, thumbnail_url,
            prompt_kind, prompt, scene_description, post_copy_draft, generated_at, preset_id
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          params: [
            this.personaId,
            candidate.id,
            index,
            item.type,
            item.url,
            item.thumbnailUrl,
            idea?.kind ?? null,
            idea?.prompt ?? null,
            idea ? JSON.stringify(idea.brief) : null,
            idea?.draft ? JSON.stringify(idea.draft) : null,
            idea?.at ?? null,
            idea?.presetId ?? null,
          ],
        };
      }),
    ];
    await this.db.batch(statements);
  }
}

function groupCandidates(rows: SqlRow[]): Candidate[] {
  const byId: Map<string, Candidate> = new Map();
  for (const row of rows) {
    const id: string = String(row.id);
    let candidate: Candidate | undefined = byId.get(id);
    if (!candidate) {
      candidate = {
        id,
        postId: String(row.post_id),
        mediaIndex: Number(row.active_media_index ?? 0),
        media: [],
        ideas: [],
        status: row.status as `${CandidateStatus}`,
        error: (row.error as string | null) ?? null,
        createdAt: Number(row.created_at),
      };
      byId.set(id, candidate);
    }
    if (row.slide_index !== null && row.slide_index !== undefined) {
      candidate.media.push({
        type: row.media_type === "VIDEO" ? "VIDEO" : "IMAGE",
        url: (row.url as string | null) ?? null,
        thumbnailUrl: (row.thumbnail_url as string | null) ?? null,
      });
      candidate.ideas.push(toIdea(row));
    }
  }
  return Array.from(byId.values());
}

function toIdea(slide: SqlRow): Idea | null {
  if (slide.prompt === null && slide.scene_description === null) return null;
  const kind: PromptKind | undefined =
    slide.prompt_kind === "video" ? "video" : slide.prompt_kind === "image" ? "image" : undefined;
  const brief: Brief = slide.scene_description
    ? (JSON.parse(String(slide.scene_description)) as Brief)
    : { pose: "", outfit: "", setting: "", lighting: "", camera: "", mood: "" };
  const draft: PostDraft | null = slide.post_copy_draft
    ? (JSON.parse(String(slide.post_copy_draft)) as PostDraft)
    : null;
  return {
    brief,
    ...(kind ? { kind } : {}),
    prompt: String(slide.prompt ?? ""),
    draft,
    at: Number(slide.generated_at ?? 0),
    ...(typeof slide.preset_id === "string" && slide.preset_id ? { presetId: slide.preset_id } : {}),
  };
}
