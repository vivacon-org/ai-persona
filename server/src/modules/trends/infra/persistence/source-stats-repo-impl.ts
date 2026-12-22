import type { Database, SqlRow } from "@/modules/shared/infra/persistence/model/database";
import type { SourceStatsRepo } from "@/modules/trends/domain/port/source-stats-repo";

export class SourceStatsRepoImpl implements SourceStatsRepo {
  constructor(
    private db: Database,
    private personaId: string,
  ) {}
  async add(sourceId: string, at: number, followers: number): Promise<void> {
    await this.db.run(
      "INSERT OR REPLACE INTO trend_source_stats (persona_id, source_id, at, followers) VALUES (?,?,?,?)",
      this.personaId,
      sourceId,
      at,
      followers,
    );
  }
  async prune(before: number): Promise<void> {
    await this.db.run(
      `DELETE FROM trend_source_stats WHERE persona_id = ? AND at < ? AND at < (SELECT MAX(s2.at) FROM trend_source_stats s2
        WHERE s2.persona_id = trend_source_stats.persona_id AND s2.source_id = trend_source_stats.source_id AND s2.at < ?)`,
      this.personaId,
      before,
      before,
    );
  }
  async growth(
    since: number,
  ): Promise<{ sourceId: string; followers: number; before: number | null; beforeAt: number | null }[]> {
    const rows: SqlRow[] = await this.db.all(
      "SELECT source_id, at, followers FROM trend_source_stats WHERE persona_id = ? ORDER BY source_id, at",
      this.personaId,
    );
    const bySource: Map<string, SqlRow[]> = new Map<string, SqlRow[]>();
    for (const row of rows) {
      const id: string = row.source_id as string;
      bySource.set(id, [...(bySource.get(id) ?? []), row]);
    }
    return [...bySource.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([sourceId, list]) => {
        const last: SqlRow = list[list.length - 1]!;
        const base: SqlRow | null | undefined =
          list.find((row) => (row.at as number) >= since && row !== last) ?? (list[0] !== last ? list[0] : null);
        return {
          sourceId,
          followers: last.followers as number,
          before: (base?.followers as number | null) ?? null,
          beforeAt: (base?.at as number | null) ?? null,
        };
      });
  }
}
