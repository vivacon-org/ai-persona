import type { Database, SqlRow, SqlValue } from "@/modules/shared/infra/persistence/model/database";
import type { Publication } from "@/modules/publishing/domain/entity/publication";
import type { PublicationRepo } from "@/modules/publishing/domain/port/publication-repo";
import type { Platform } from "@/modules/publishing/domain/valueobject/platform";
import type { PlatformResult } from "@/modules/publishing/domain/valueobject/platform-result";
import type { PublicationAssetFilter } from "@/modules/publishing/domain/valueobject/publication-asset-filter";
import { PublicationStatus } from "@/modules/publishing/domain/valueobject/publication-status";
import {
  parsePlatform,
  parsePublicationFormat,
  parsePublicationStatus,
  parsePublishMode,
  parseStringList,
} from "./publication-column-parsers";

type SqlStatement = { sql: string; params: SqlValue[] };

/** A WHERE condition and its parameters. Child writes of saveIfUnchanged use it so they apply only under the expected version. */
type Guard = { sql: string; params: SqlValue[] };

const ALWAYS: Guard = { sql: "1 = 1", params: [] };

function versionGuard(personaId: string, id: string, version: number): Guard {
  return {
    sql: "EXISTS (SELECT 1 FROM studio_publications WHERE persona_id = ? AND id = ? AND version = ?)",
    params: [personaId, id, version],
  };
}

const PUBLICATION_JOIN_SELECT: string = `SELECT
  p.id,
  p.caption,
  p.hashtags,
  p.alt_text,
  p.location_id,
  p.collaborators,
  p.ai_label,
  p.paid_partnership,
  p.offer_id,
  p.mode,
  p.format,
  p.status,
  p.scheduled_at,
  p.published_at,
  p.created_at,
  p.updated_at,
  p.version,
  a.position AS asset_position,
  a.asset_id,
  t.platform AS target_platform,
  t.ok AS target_ok,
  t.external_post_id AS target_external_id,
  t.permalink AS target_permalink,
  t.error AS target_error,
  t.unconfirmed AS target_unconfirmed
FROM studio_publications p
LEFT JOIN studio_publication_assets a ON a.persona_id = p.persona_id AND a.publication_id = p.id
LEFT JOIN studio_publication_targets t ON t.persona_id = p.persona_id AND t.publication_id = p.id`;

/** Due scheduled posts of one persona (index studio_publications_persona_status_scheduled). Parameters: persona, status, now. */
const DUE_WHERE: string = "persona_id = ? AND status = ? AND scheduled_at <= ?";
/** Stale "publishing" posts of one persona (index studio_publications_persona_status_updated). Parameters: persona, status, updatedBefore. */
const STALE_WHERE: string = "persona_id = ? AND status = ? AND updated_at < ?";

function syncSocialPostsStmts(personaId: string, publication: Publication, guard: Guard): SqlStatement[] {
  const seenAt: number = publication.publishedAt ?? publication.updatedAt ?? publication.createdAt;
  return (publication.results ?? [])
    .filter((result): result is PlatformResult & { id: string } => result.ok && Boolean(result.id))
    .map((result) => ({
      // INSERT ... SELECT needs a WHERE before ON CONFLICT (SQLite parsing rule); the guard provides it.
      sql: `INSERT INTO social_posts (persona_id, platform, post_id, publication_id, permalink, title, published_at, first_seen_at, last_seen_at)
        SELECT ?, ?, ?, ?, ?, ?, ?, ?, ? WHERE ${guard.sql}
        ON CONFLICT (persona_id, platform, post_id) DO UPDATE SET
          publication_id = excluded.publication_id,
          permalink = COALESCE(excluded.permalink, social_posts.permalink),
          title = COALESCE(excluded.title, social_posts.title),
          published_at = COALESCE(excluded.published_at, social_posts.published_at),
          last_seen_at = MAX(social_posts.last_seen_at, excluded.last_seen_at)`,
      params: [
        personaId,
        result.platform,
        result.id,
        publication.id,
        result.permalink ?? null,
        publication.caption || null,
        publication.publishedAt ?? null,
        seenAt,
        seenAt,
        ...guard.params,
      ],
    }));
}

function childSyncStmts(personaId: string, publication: Publication, guard: Guard): SqlStatement[] {
  const assetIds: string[] = publication.resultIds ?? [];
  const resultsByPlatform: Map<Platform, PlatformResult> = new Map(
    (publication.results ?? []).map((result) => [result.platform, result]),
  );
  const allPlatforms: Platform[] = [...new Set([...(publication.platforms ?? []), ...resultsByPlatform.keys()])];
  return [
    {
      sql: `DELETE FROM studio_publication_assets WHERE persona_id = ? AND publication_id = ? AND ${guard.sql}`,
      params: [personaId, publication.id, ...guard.params],
    },
    ...assetIds.map((assetId, position) => ({
      sql: `INSERT INTO studio_publication_assets (persona_id, publication_id, position, asset_id) SELECT ?, ?, ?, ? WHERE ${guard.sql}`,
      params: [personaId, publication.id, position, assetId, ...guard.params],
    })),
    {
      sql: `DELETE FROM studio_publication_targets WHERE persona_id = ? AND publication_id = ? AND ${guard.sql}`,
      params: [personaId, publication.id, ...guard.params],
    },
    ...allPlatforms.map((platform) => {
      const result: PlatformResult | undefined = resultsByPlatform.get(platform);
      return {
        sql: `INSERT INTO studio_publication_targets (
          persona_id, publication_id, platform, ok, external_post_id, permalink, error, unconfirmed, extra
        ) SELECT ?, ?, ?, ?, ?, ?, ?, ?, NULL WHERE ${guard.sql}`,
        params: [
          personaId,
          publication.id,
          platform,
          result ? (result.ok ? 1 : 0) : null,
          result?.id ?? null,
          result?.permalink ?? null,
          result?.error ?? null,
          result?.unconfirmed ? 1 : 0,
          ...guard.params,
        ],
      };
    }),
    ...syncSocialPostsStmts(personaId, publication, guard),
  ];
}

/** Column values of studio_publications (except id, created_at, version, platform_extra), in UPDATE/INSERT order. */
function rowValues(publication: Publication): SqlValue[] {
  return [
    publication.caption ?? "",
    JSON.stringify(publication.hashtags ?? []),
    publication.altText ?? "",
    publication.locationId ?? null,
    JSON.stringify(publication.collaborators ?? []),
    publication.aiLabel ? 1 : 0,
    publication.paidPartnership ? 1 : 0,
    publication.offerId ?? null,
    publication.mode ?? "schedule",
    publication.format ?? null,
    publication.status,
    publication.scheduledAt ?? null,
    publication.publishedAt ?? null,
    publication.updatedAt ?? publication.createdAt,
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
      const format = parsePublicationFormat(row.format, id);
      acc = {
        pub: {
          id,
          resultIds: [],
          caption: String(row.caption ?? ""),
          hashtags: parseStringList("hashtags", row.hashtags, id),
          altText: String(row.alt_text ?? ""),
          locationId: (row.location_id as string | null) ?? null,
          collaborators: parseStringList("collaborators", row.collaborators, id),
          aiLabel: Boolean(row.ai_label),
          paidPartnership: Boolean(row.paid_partnership),
          offerId: typeof row.offer_id === "string" ? row.offer_id : null,
          platforms: [],
          mode: parsePublishMode(row.mode, id),
          ...(format ? { format } : {}),
          scheduledAt: (row.scheduled_at as number | null) ?? null,
          status: parsePublicationStatus(row.status, id),
          results: [],
          publishedAt: (row.published_at as number | null) ?? null,
          createdAt: Number(row.created_at),
          updatedAt: Number(row.updated_at),
          version: Number(row.version ?? 0),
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
      const platform = parsePlatform(row.target_platform, id);
      acc.platforms.add(platform);
      if (row.target_ok !== null && row.target_ok !== undefined) {
        const result: PlatformResult = {
          platform,
          ok: Boolean(row.target_ok),
          ...(row.target_external_id ? { id: String(row.target_external_id) } : {}),
          ...(row.target_permalink ? { permalink: String(row.target_permalink) } : {}),
          ...(row.target_error ? { error: String(row.target_error) } : {}),
          ...(row.target_unconfirmed ? { unconfirmed: true } : {}),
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
  constructor(
    private db: Database,
    private personaId: string,
  ) {}
  async find(id: string): Promise<Publication | null> {
    const rows: SqlRow[] = await this.db.all(
      `${PUBLICATION_JOIN_SELECT} WHERE p.persona_id = ? AND p.id = ? ORDER BY a.position, t.platform`,
      this.personaId,
      id,
    );
    return groupPublications(rows)[0] ?? null;
  }
  async list(): Promise<Publication[]> {
    const rows: SqlRow[] = await this.db.all(
      `${PUBLICATION_JOIN_SELECT} WHERE p.persona_id = ? ORDER BY p.created_at DESC, p.id, a.position, t.platform`,
      this.personaId,
    );
    return groupPublications(rows);
  }
  async dueScheduledIds(now: number): Promise<string[]> {
    const rows: SqlRow[] = await this.db.all(
      `SELECT id FROM studio_publications WHERE ${DUE_WHERE} ORDER BY scheduled_at, id`,
      this.personaId,
      PublicationStatus.SCHEDULED,
      now,
    );
    return rows.map((row) => String(row.id));
  }
  async findStalePublishing(updatedBefore: number): Promise<Publication[]> {
    const rows: SqlRow[] = await this.db.all(
      `${PUBLICATION_JOIN_SELECT}
      WHERE p.persona_id = ? AND p.id IN (SELECT id FROM studio_publications WHERE ${STALE_WHERE})
      ORDER BY p.updated_at, p.id, a.position, t.platform`,
      this.personaId,
      this.personaId,
      PublicationStatus.PUBLISHING,
      updatedBefore,
    );
    return groupPublications(rows);
  }
  async hasDueOrStale(now: number, updatedBefore: number): Promise<boolean> {
    // Two index-backed EXISTS probes; an OR in one WHERE could not use both indexes.
    const row: SqlRow | undefined = await this.db.get(
      `SELECT
        EXISTS (SELECT 1 FROM studio_publications WHERE ${DUE_WHERE})
        OR EXISTS (SELECT 1 FROM studio_publications WHERE ${STALE_WHERE}) AS found`,
      this.personaId,
      PublicationStatus.SCHEDULED,
      now,
      this.personaId,
      PublicationStatus.PUBLISHING,
      updatedBefore,
    );
    return Boolean(row?.found);
  }
  async assetIds(filter: PublicationAssetFilter = {}): Promise<Set<string>> {
    const conditions: string[] = ["p.persona_id = ?"];
    const params: SqlValue[] = [this.personaId];
    if (filter.status !== undefined) {
      conditions.push("p.status = ?");
      params.push(filter.status);
    }
    if (filter.notStatus !== undefined) {
      conditions.push("p.status <> ?");
      params.push(filter.notStatus);
    }
    if (filter.exceptPublicationId !== undefined) {
      conditions.push("p.id <> ?");
      params.push(filter.exceptPublicationId);
    }
    const rows: SqlRow[] = await this.db.all(
      `SELECT DISTINCT a.asset_id FROM studio_publication_assets a
      JOIN studio_publications p ON p.persona_id = a.persona_id AND p.id = a.publication_id
      WHERE ${conditions.join(" AND ")}`,
      ...params,
    );
    return new Set(rows.map((row) => String(row.asset_id)));
  }
  async publishedByOffer(): Promise<Map<string, number>> {
    const rows: SqlRow[] = await this.db.all(
      `SELECT offer_id, COUNT(*) AS posts FROM studio_publications
       WHERE persona_id = ? AND status = ? AND offer_id IS NOT NULL GROUP BY offer_id`,
      this.personaId,
      PublicationStatus.PUBLISHED,
    );
    return new Map(rows.map((row) => [String(row.offer_id), Number(row.posts)]));
  }
  async save(publication: Publication): Promise<void> {
    const saveStmt: SqlStatement = {
      sql: `INSERT INTO studio_publications (
        caption, hashtags, alt_text, location_id, collaborators, ai_label, paid_partnership, offer_id,
        mode, format, status, scheduled_at, published_at, updated_at, persona_id, id, created_at, version, platform_extra
      ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,NULL)
      ON CONFLICT (persona_id, id) DO UPDATE SET
        caption = excluded.caption,
        hashtags = excluded.hashtags,
        alt_text = excluded.alt_text,
        location_id = excluded.location_id,
        collaborators = excluded.collaborators,
        ai_label = excluded.ai_label,
        paid_partnership = excluded.paid_partnership,
        offer_id = excluded.offer_id,
        mode = excluded.mode,
        format = excluded.format,
        status = excluded.status,
        scheduled_at = excluded.scheduled_at,
        published_at = excluded.published_at,
        updated_at = excluded.updated_at,
        created_at = excluded.created_at,
        platform_extra = NULL,
        version = studio_publications.version + 1`,
      params: [...rowValues(publication), this.personaId, publication.id, publication.createdAt, publication.version],
    };
    await this.db.batch([saveStmt, ...childSyncStmts(this.personaId, publication, ALWAYS)]);
  }
  /**
   * One batch (a transaction on SQLite and D1): every child write is guarded on the expected version, and the parent
   * UPDATE that bumps the version runs last, so all guards see the version from before this write. Either the whole
   * batch applies or none of it does; the parent UPDATE's change count tells which.
   */
  async saveIfUnchanged(previous: Publication, next: Publication): Promise<Publication | null> {
    const expected: number = previous.version;
    const target: Publication = { ...next, id: previous.id };
    const changes: number[] = await this.db.batch([
      ...childSyncStmts(this.personaId, target, versionGuard(this.personaId, previous.id, expected)),
      {
        sql: `UPDATE studio_publications SET
          caption = ?,
          hashtags = ?,
          alt_text = ?,
          location_id = ?,
          collaborators = ?,
          ai_label = ?,
          paid_partnership = ?,
          offer_id = ?,
          mode = ?,
          format = ?,
          status = ?,
          scheduled_at = ?,
          published_at = ?,
          updated_at = ?,
          version = version + 1
        WHERE persona_id = ? AND id = ? AND version = ?`,
        params: [...rowValues(target), this.personaId, previous.id, expected],
      },
    ]);
    if (changes[changes.length - 1] !== 1) return null;
    return { ...target, version: expected + 1 };
  }
  async remove(id: string): Promise<void> {
    await this.db.batch([
      {
        sql: "DELETE FROM studio_publication_assets WHERE persona_id = ? AND publication_id = ?",
        params: [this.personaId, id],
      },
      {
        sql: "DELETE FROM studio_publication_targets WHERE persona_id = ? AND publication_id = ?",
        params: [this.personaId, id],
      },
      { sql: "DELETE FROM studio_publications WHERE persona_id = ? AND id = ?", params: [this.personaId, id] },
    ]);
  }
}
