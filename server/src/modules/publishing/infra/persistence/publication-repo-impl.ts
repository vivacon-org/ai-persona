import type { Database, SqlRow, SqlValue } from "@/modules/shared/infra/persistence/model/database";
import type { Publication } from "@/modules/publishing/domain/entity/publication";
import type { PublicationRepo } from "@/modules/publishing/domain/port/publication-repo";
import type { Platform } from "@/modules/publishing/domain/valueobject/platform";
import type { PlatformResult } from "@/modules/publishing/domain/valueobject/platform-result";
import type { PublicationFormat } from "@/modules/publishing/domain/valueobject/publication-format";
import type { PublicationStatus } from "@/modules/publishing/domain/valueobject/publication-status";
import type { PublishMode } from "@/modules/publishing/domain/valueobject/publish-mode";

const PUBLICATION_JOIN_SELECT: string = `SELECT
  p.id,
  p.caption,
  p.hashtags,
  p.alt_text,
  p.location_id,
  p.collaborators,
  p.mode,
  p.format,
  p.status,
  p.scheduled_at,
  p.published_at,
  p.created_at,
  p.updated_at,
  a.position AS asset_position,
  a.asset_id,
  t.platform AS target_platform,
  t.ok AS target_ok,
  t.external_post_id AS target_external_id,
  t.permalink AS target_permalink,
  t.error AS target_error
FROM studio_publications p
LEFT JOIN studio_publication_assets a ON a.publication_id = p.id
LEFT JOIN studio_publication_targets t ON t.publication_id = p.id`;

function syncSocialPostsStmts(publication: Publication): { sql: string; params: SqlValue[] }[] {
  const seenAt: number = publication.publishedAt ?? publication.updatedAt ?? publication.createdAt;
  return (publication.results ?? [])
    .filter((result): result is PlatformResult & { id: string } => result.ok && Boolean(result.id))
    .map((result) => ({
      sql: `INSERT INTO social_posts (platform, post_id, publication_id, permalink, title, published_at, first_seen_at, last_seen_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT (platform, post_id) DO UPDATE SET
          publication_id = excluded.publication_id,
          permalink = COALESCE(excluded.permalink, social_posts.permalink),
          title = COALESCE(excluded.title, social_posts.title),
          published_at = COALESCE(excluded.published_at, social_posts.published_at),
          last_seen_at = MAX(social_posts.last_seen_at, excluded.last_seen_at)`,
      params: [
        result.platform,
        result.id,
        publication.id,
        result.permalink ?? null,
        publication.caption || null,
        publication.publishedAt ?? null,
        seenAt,
        seenAt,
      ],
    }));
}

function childSyncStmts(publication: Publication): { sql: string; params: SqlValue[] }[] {
  const assetIds: string[] = publication.resultIds ?? [];
  const resultsByPlatform: Map<Platform, PlatformResult> = new Map(
    (publication.results ?? []).map((result) => [result.platform, result]),
  );
  const allPlatforms: Platform[] = [...new Set([...(publication.platforms ?? []), ...resultsByPlatform.keys()])];
  return [
    { sql: "DELETE FROM studio_publication_assets WHERE publication_id = ?", params: [publication.id] },
    ...assetIds.map((assetId, position) => ({
      sql: "INSERT INTO studio_publication_assets (publication_id, position, asset_id) VALUES (?, ?, ?)",
      params: [publication.id, position, assetId],
    })),
    { sql: "DELETE FROM studio_publication_targets WHERE publication_id = ?", params: [publication.id] },
    ...allPlatforms.map((platform) => {
      const result: PlatformResult | undefined = resultsByPlatform.get(platform);
      return {
        sql: `INSERT INTO studio_publication_targets (
          publication_id, platform, ok, external_post_id, permalink, error, extra
        ) VALUES (?, ?, ?, ?, ?, ?, NULL)`,
        params: [
          publication.id,
          platform,
          result ? (result.ok ? 1 : 0) : null,
          result?.id ?? null,
          result?.permalink ?? null,
          result?.error ?? null,
        ],
      };
    }),
    ...syncSocialPostsStmts(publication),
  ];
}

function groupPublications(rows: SqlRow[]): Publication[] {
  type Accumulator = {
    pub: Publication;
    assets: Map<number, string>;
    platforms: Set<Platform>;
    results: Map<Platform, PlatformResult>;
  };
  const byId: Map<string, Accumulator> = new Map();
  for (const row of rows) {
    const id: string = String(row.id);
    let acc: Accumulator | undefined = byId.get(id);
    if (!acc) {
      const format: PublicationFormat | undefined = (row.format as PublicationFormat | null) ?? undefined;
      acc = {
        pub: {
          id,
          resultIds: [],
          caption: String(row.caption ?? ""),
          hashtags: JSON.parse(String(row.hashtags ?? "[]")) as string[],
          altText: String(row.alt_text ?? ""),
          locationId: (row.location_id as string | null) ?? null,
          collaborators: JSON.parse(String(row.collaborators ?? "[]")) as string[],
          platforms: [],
          mode: row.mode as PublishMode,
          ...(format ? { format } : {}),
          scheduledAt: (row.scheduled_at as number | null) ?? null,
          status: row.status as `${PublicationStatus}`,
          results: [],
          publishedAt: (row.published_at as number | null) ?? null,
          createdAt: Number(row.created_at),
          updatedAt: Number(row.updated_at),
        },
        assets: new Map(),
        platforms: new Set(),
        results: new Map(),
      };
      byId.set(id, acc);
    }
    if (row.asset_position !== null && row.asset_position !== undefined && row.asset_id !== null) {
      acc.assets.set(Number(row.asset_position), String(row.asset_id));
    }
    if (row.target_platform !== null && row.target_platform !== undefined) {
      const platform: Platform = row.target_platform as Platform;
      acc.platforms.add(platform);
      if (row.target_ok !== null && row.target_ok !== undefined) {
        const result: PlatformResult = {
          platform,
          ok: Boolean(row.target_ok),
          ...(row.target_external_id ? { id: String(row.target_external_id) } : {}),
          ...(row.target_permalink ? { permalink: String(row.target_permalink) } : {}),
          ...(row.target_error ? { error: String(row.target_error) } : {}),
        };
        acc.results.set(platform, result);
      }
    }
  }
  return Array.from(byId.values(), (acc) => ({
    ...acc.pub,
    resultIds: Array.from(acc.assets.entries())
      .sort(([a], [b]) => a - b)
      .map(([, assetId]) => assetId),
    platforms: Array.from(acc.platforms),
    results: Array.from(acc.results.values()),
  }));
}

export class PublicationRepoImpl implements PublicationRepo {
  constructor(private db: Database) {}
  async find(id: string): Promise<Publication | null> {
    const rows: SqlRow[] = await this.db.all(
      `${PUBLICATION_JOIN_SELECT} WHERE p.id = ? ORDER BY a.position, t.platform`,
      id,
    );
    return groupPublications(rows)[0] ?? null;
  }
  async list(): Promise<Publication[]> {
    const rows: SqlRow[] = await this.db.all(
      `${PUBLICATION_JOIN_SELECT} ORDER BY p.created_at DESC, p.id, a.position, t.platform`,
    );
    return groupPublications(rows);
  }
  async save(publication: Publication): Promise<void> {
    const saveStmt: { sql: string; params: SqlValue[] } = {
      sql: `INSERT OR REPLACE INTO studio_publications (
        id, caption, hashtags, alt_text, location_id, collaborators,
        mode, format, status, scheduled_at, published_at, created_at, updated_at, platform_extra
      ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,NULL)`,
      params: [
        publication.id,
        publication.caption ?? "",
        JSON.stringify(publication.hashtags ?? []),
        publication.altText ?? "",
        publication.locationId ?? null,
        JSON.stringify(publication.collaborators ?? []),
        publication.mode ?? "schedule",
        publication.format ?? null,
        publication.status,
        publication.scheduledAt ?? null,
        publication.publishedAt ?? null,
        publication.createdAt,
        publication.updatedAt ?? publication.createdAt,
      ],
    };
    await this.db.batch([saveStmt, ...childSyncStmts(publication)]);
  }
  async saveIfUnchanged(previous: Publication, next: Publication): Promise<boolean> {
    const row: SqlRow | undefined = await this.db.get(
      `UPDATE studio_publications SET
        caption = ?,
        hashtags = ?,
        alt_text = ?,
        location_id = ?,
        collaborators = ?,
        mode = ?,
        format = ?,
        status = ?,
        scheduled_at = ?,
        published_at = ?,
        updated_at = ?
      WHERE id = ? AND status = ? AND updated_at = ? AND mode = ? AND caption = ? AND COALESCE(format, '') = ?
      RETURNING id`,
      next.caption ?? "",
      JSON.stringify(next.hashtags ?? []),
      next.altText ?? "",
      next.locationId ?? null,
      JSON.stringify(next.collaborators ?? []),
      next.mode ?? "schedule",
      next.format ?? null,
      next.status,
      next.scheduledAt ?? null,
      next.publishedAt ?? null,
      next.updatedAt ?? next.createdAt,
      previous.id,
      previous.status,
      previous.updatedAt ?? previous.createdAt,
      previous.mode ?? "schedule",
      previous.caption ?? "",
      previous.format ?? "",
    );
    if (!row) return false;
    await this.db.batch(childSyncStmts(next));
    return true;
  }
  async remove(id: string): Promise<void> {
    await this.db.batch([
      { sql: "DELETE FROM studio_publication_assets WHERE publication_id = ?", params: [id] },
      { sql: "DELETE FROM studio_publication_targets WHERE publication_id = ?", params: [id] },
      { sql: "DELETE FROM studio_publications WHERE id = ?", params: [id] },
    ]);
  }
}
