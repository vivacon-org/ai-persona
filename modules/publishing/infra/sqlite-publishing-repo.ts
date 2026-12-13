import type { Sql } from "../../shared/infra/sqlite";
import type { MetricsRepo, MetricsRow } from "../domain/insights-port";
import type { Publication, PublicationRepo } from "../domain/publication";

type Row = Record<string, any>;

export class SqlitePublicationRepo implements PublicationRepo {
  constructor(private db: Sql) {}
  async find(id: string) {
    const r = await this.db.get("SELECT data FROM publications WHERE id = ?", id) as Row | undefined;
    return r ? (JSON.parse(r.data) as Publication) : null;
  }
  async list() {
    return (await this.db.all("SELECT data FROM publications ORDER BY created_at DESC, id") as Row[]).map(
      (r) => JSON.parse(r.data) as Publication,
    );
  }
  async save(p: Publication) {
    await this.db.run("INSERT OR REPLACE INTO publications VALUES (?,?,?,?)", p.id, JSON.stringify(p), p.status, p.createdAt);
  }
  async saveIfUnchanged(previous: Publication, next: Publication) {
    const row = await this.db.get("UPDATE publications SET data = ?, status = ? WHERE id = ? AND data = ? RETURNING id",
      JSON.stringify(next), next.status, previous.id, JSON.stringify(previous));
    return Boolean(row);
  }
  async remove(id: string) {
    await this.db.run("DELETE FROM publications WHERE id = ?", id);
  }
}

export class SqliteMetricsRepo implements MetricsRepo {
  constructor(private db: Sql) {}
  async add(m: MetricsRow) {
    await this.db.run(`INSERT OR REPLACE INTO post_metrics (publication_id, at, media_id, reach, likes, comments, saved, shares, views, error)
      VALUES (?,?,?,?,?,?,?,?,?,?)`, m.publicationId, m.at, m.mediaId, m.reach, m.likes, m.comments, m.saved, m.shares, m.views, m.error);
  }
  async list(): Promise<MetricsRow[]> {
    return (await this.db.all("SELECT * FROM post_metrics ORDER BY publication_id, at") as Row[]).map((r) => ({
      publicationId: r.publication_id, at: r.at, mediaId: r.media_id ?? null, reach: r.reach ?? null, likes: r.likes ?? null,
      comments: r.comments ?? null, saved: r.saved ?? null, shares: r.shares ?? null, views: r.views ?? null, error: r.error ?? null,
    }));
  }
}
