import type { Database, SqlRow } from "@/modules/shared/infra/persistence/model/database";
import type { Offer } from "@/modules/offers/domain/entity/offer";
import type { OfferRepo } from "@/modules/offers/domain/port/offer-repo";
import type { OfferDay } from "@/modules/offers/domain/valueobject/offer-day";
import type { OfferEarning } from "@/modules/offers/domain/valueobject/offer-earning";
import { parseOfferKind } from "./offer-kind-column";

const COLUMNS = "o.id, o.kind, o.title, o.url, o.details, o.code, o.shown, o.created_at, o.updated_at";

function offerOf(row: SqlRow): Offer {
  return {
    id: String(row.id),
    kind: parseOfferKind(row.kind),
    title: String(row.title),
    url: String(row.url),
    details: String(row.details),
    code: String(row.code),
    shown: Boolean(row.shown),
    createdAt: Number(row.created_at),
    updatedAt: Number(row.updated_at),
  };
}

export class OfferRepoImpl implements OfferRepo {
  constructor(
    private db: Database,
    private personaId: string,
  ) {}

  async list(sinceDay: string): Promise<(Offer & { clicks: number })[]> {
    const rows: SqlRow[] = await this.db.all(
      `SELECT ${COLUMNS}, COALESCE(s.clicks, 0) AS clicks
       FROM offers o
       LEFT JOIN (
         SELECT offer_id, SUM(hits) AS clicks FROM offer_stats WHERE persona_id = ? AND day >= ? GROUP BY offer_id
       ) s ON s.offer_id = o.id
       WHERE o.persona_id = ?
       ORDER BY o.created_at DESC, o.id`,
      this.personaId,
      sinceDay,
      this.personaId,
    );
    return rows.map((row) => ({ ...offerOf(row), clicks: Number(row.clicks) }));
  }

  async find(id: string): Promise<Offer | null> {
    const row: SqlRow | undefined = await this.db.get(
      `SELECT ${COLUMNS} FROM offers o WHERE o.persona_id = ? AND o.id = ?`,
      this.personaId,
      id,
    );
    return row ? offerOf(row) : null;
  }

  async save(offer: Offer, max: number): Promise<boolean> {
    // The count and the insert are one statement, so two tabs cannot both add the last one.
    const [changes] = await this.db.batch([
      {
        sql: `INSERT INTO offers (persona_id, id, kind, title, url, details, code, shown, created_at, updated_at)
          SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
          WHERE (SELECT COUNT(*) FROM offers WHERE persona_id = ? AND id <> ?) < ?
          ON CONFLICT (persona_id, id) DO UPDATE SET
            kind = excluded.kind, title = excluded.title, url = excluded.url, details = excluded.details,
            code = excluded.code, shown = excluded.shown, updated_at = excluded.updated_at`,
        params: [
          this.personaId,
          offer.id,
          offer.kind,
          offer.title,
          offer.url,
          offer.details,
          offer.code,
          offer.shown ? 1 : 0,
          offer.createdAt,
          offer.updatedAt,
          this.personaId,
          offer.id,
          max,
        ],
      },
    ]);
    return changes === 1;
  }

  async remove(id: string): Promise<void> {
    await this.db.batch([
      { sql: "DELETE FROM offer_stats WHERE persona_id = ? AND offer_id = ?", params: [this.personaId, id] },
      { sql: "DELETE FROM offer_earnings WHERE persona_id = ? AND offer_id = ?", params: [this.personaId, id] },
      { sql: "DELETE FROM offers WHERE persona_id = ? AND id = ?", params: [this.personaId, id] },
    ]);
  }

  async days(sinceDay: string): Promise<OfferDay[]> {
    const rows: SqlRow[] = await this.db.all(
      `SELECT day,
         SUM(CASE WHEN offer_id = '' THEN hits ELSE 0 END) AS views,
         SUM(CASE WHEN offer_id <> '' THEN hits ELSE 0 END) AS clicks
       FROM offer_stats WHERE persona_id = ? AND day >= ? GROUP BY day ORDER BY day`,
      this.personaId,
      sinceDay,
    );
    return rows.map((row) => ({ day: String(row.day), views: Number(row.views), clicks: Number(row.clicks) }));
  }

  async earnings(): Promise<OfferEarning[]> {
    const rows: SqlRow[] = await this.db.all(
      `SELECT offer_id, month, currency, amount FROM offer_earnings WHERE persona_id = ?
       ORDER BY month DESC, offer_id, currency`,
      this.personaId,
    );
    return rows.map((row) => ({
      offerId: String(row.offer_id),
      month: String(row.month),
      currency: String(row.currency),
      amount: Number(row.amount),
    }));
  }

  async setEarning({ offerId, month, currency, amount }: OfferEarning): Promise<void> {
    if (amount === 0)
      return this.db.run(
        "DELETE FROM offer_earnings WHERE persona_id = ? AND offer_id = ? AND month = ? AND currency = ?",
        this.personaId,
        offerId,
        month,
        currency,
      );
    await this.db.run(
      `INSERT INTO offer_earnings (persona_id, offer_id, month, currency, amount) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT (persona_id, offer_id, month, currency) DO UPDATE SET amount = excluded.amount`,
      this.personaId,
      offerId,
      month,
      currency,
      amount,
    );
  }

  async pruneStats(beforeDay: string): Promise<void> {
    await this.db.run("DELETE FROM offer_stats WHERE persona_id = ? AND day < ?", this.personaId, beforeDay);
  }
}
