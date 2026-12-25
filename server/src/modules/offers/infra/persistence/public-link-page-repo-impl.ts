import type { Database, SqlRow } from "@/modules/shared/infra/persistence/model/database";
import type { PublicLinkPageRepo } from "@/modules/offers/domain/port/public-link-page-repo";
import type { PublicLinkPage } from "@/modules/offers/domain/valueobject/public-link-page";
import { parseOfferKind } from "./offer-kind-column";

export class PublicLinkPageRepoImpl implements PublicLinkPageRepo {
  constructor(private db: Database) {}

  async find(handle: string): Promise<PublicLinkPage | null> {
    const rows: SqlRow[] = await this.db.all(
      `SELECT /* all personas */ p.handle, p.title AS page_title, p.bio, o.id, o.kind, o.title, o.url, o.details, o.code
       FROM link_pages p
       LEFT JOIN offers o ON o.persona_id = p.persona_id AND o.shown = 1
       WHERE p.handle = ? AND p.published = 1
       ORDER BY o.created_at DESC, o.id`,
      handle,
    );
    const [first] = rows;
    if (!first) return null;
    return {
      handle: String(first.handle),
      title: String(first.page_title),
      bio: String(first.bio),
      offers: rows
        .filter((row) => row.id !== null)
        .map((row) => ({
          id: String(row.id),
          kind: parseOfferKind(row.kind),
          title: String(row.title),
          url: String(row.url),
          details: String(row.details),
          code: String(row.code),
        })),
    };
  }

  async count(handle: string, offerId: string | null, day: string): Promise<void> {
    if (offerId === null)
      return this.db.run(
        `INSERT /* all personas */ INTO offer_stats (persona_id, day, offer_id, hits)
         SELECT persona_id, ?, '', 1 FROM link_pages WHERE handle = ? AND published = 1
         ON CONFLICT (persona_id, day, offer_id) DO UPDATE SET hits = hits + 1`,
        day,
        handle,
      );
    await this.db.run(
      `INSERT /* all personas */ INTO offer_stats (persona_id, day, offer_id, hits)
       SELECT p.persona_id, ?, o.id, 1 FROM link_pages p
       JOIN offers o ON o.persona_id = p.persona_id AND o.id = ? AND o.shown = 1
       WHERE p.handle = ? AND p.published = 1
       ON CONFLICT (persona_id, day, offer_id) DO UPDATE SET hits = hits + 1`,
      day,
      offerId,
      handle,
    );
  }
}
