import { describe, expect, it } from "vitest";
import {
  PublicationRepoImpl,
  STALE_PUBLISHING_MS,
  stalePublishingCutoff,
  PublicationFormat,
  type Publication,
} from "@/modules/publishing";
import { ResultRepoImpl } from "@/modules/studio";
import type { Database, SqlValue } from "@/modules/shared/infra/persistence/model/database";
import { openNodeSql } from "@/modules/shared/infra/persistence/sqlite-provider";

const T0: number = 1_700_000_000_000;

function publication(id: string, over: Partial<Publication> = {}): Publication {
  return {
    id,
    resultIds: [`${id}-asset`],
    caption: "Caption",
    hashtags: [],
    altText: "",
    locationId: null,
    collaborators: [],
    aiLabel: true,
    paidPartnership: false,
    offerId: null,
    platforms: ["facebook", "instagram"],
    mode: "now",
    scheduledAt: null,
    status: "draft",
    results: [],
    publishedAt: null,
    createdAt: T0,
    updatedAt: T0,
    version: 0,
    ...over,
  };
}

async function count(db: Database, sql: string, ...params: SqlValue[]): Promise<number> {
  return Number((await db.get(sql, ...params))?.n ?? 0);
}

/** A Database whose batch runs one extra statement that fails, at the given position (counted from the end). */
function failingBatchAt(db: Database, fromEnd: number): Database {
  return {
    all: (sql: string, ...params: SqlValue[]) => db.all(sql, ...params),
    get: (sql: string, ...params: SqlValue[]) => db.get(sql, ...params),
    run: (sql: string, ...params: SqlValue[]) => db.run(sql, ...params),
    exec: (sql: string) => db.exec(sql),
    batch: (statements: { sql: string; params?: SqlValue[] }[]): Promise<number[]> => {
      const at: number = statements.length - fromEnd;
      return db.batch([
        ...statements.slice(0, at),
        { sql: "INSERT INTO table_that_does_not_exist (x) VALUES (1)" },
        ...statements.slice(at),
      ]);
    },
  };
}

describe("PublicationRepoImpl optimistic lock (version)", () => {
  it("bumps the version on every write and rejects a stale previous, even in the same millisecond", async () => {
    const db: Database = await openNodeSql(":memory:");
    const repo: PublicationRepoImpl = new PublicationRepoImpl(db, "owner");
    const draft: Publication = publication("p1");
    await repo.save(draft);
    expect((await repo.find("p1"))?.version).toBe(0);

    // Same status, same updatedAt, same caption: the old status+updated_at lock could not tell these apart.
    const first: Publication | null = await repo.saveIfUnchanged(draft, { ...draft, hashtags: ["a"] });
    expect(first).toEqual({ ...draft, hashtags: ["a"], version: 1 });
    expect(await repo.saveIfUnchanged(draft, { ...draft, hashtags: ["b"] })).toBeNull();
    expect(await repo.find("p1")).toEqual({ ...draft, hashtags: ["a"], version: 1 });

    const second: Publication | null = await repo.saveIfUnchanged(first!, { ...first!, status: "publishing" });
    expect(second?.version).toBe(2);
    expect((await repo.find("p1"))?.version).toBe(2);

    // An unconditional save of an existing row also bumps the version, so older copies can no longer win.
    await repo.save({ ...second!, caption: "edited" });
    expect((await repo.find("p1"))?.version).toBe(3);
    expect(await repo.saveIfUnchanged(second!, { ...second!, status: "failed" })).toBeNull();
  });

  it("a rejected write changes no child row (assets, targets, social_posts)", async () => {
    const db: Database = await openNodeSql(":memory:");
    const repo: PublicationRepoImpl = new PublicationRepoImpl(db, "owner");
    const draft: Publication = publication("p1");
    await repo.save(draft);
    const claimed: Publication | null = await repo.saveIfUnchanged(draft, { ...draft, status: "publishing" });
    expect(claimed).not.toBeNull();

    const stale: Publication | null = await repo.saveIfUnchanged(draft, {
      ...draft,
      resultIds: ["other-asset"],
      status: "published",
      results: [{ platform: "instagram", ok: true, id: "ig-1" }],
    });
    expect(stale).toBeNull();
    expect(await repo.find("p1")).toEqual({ ...draft, status: "publishing", version: 1 });
    expect(await count(db, "SELECT COUNT(*) AS n FROM social_posts")).toBe(0);
    expect(
      await count(
        db,
        "SELECT COUNT(*) AS n FROM studio_publication_targets WHERE publication_id = 'p1' AND ok IS NOT NULL",
      ),
    ).toBe(0);
  });

  it("writes the row and its children as one transaction: a failure anywhere leaves everything as it was", async () => {
    const db: Database = await openNodeSql(":memory:");
    const repo: PublicationRepoImpl = new PublicationRepoImpl(db, "owner");
    const publishing: Publication = publication("p1", { status: "publishing", version: 0 });
    await repo.save(publishing);
    const next: Publication = {
      ...publishing,
      results: [{ platform: "instagram", ok: true, id: "ig-1", permalink: "https://ig/p/1" }],
      updatedAt: T0 + 1,
    };
    for (const fromEnd of [0, 1, 3]) {
      // 0: after the parent UPDATE; 1: just before it; 3: among the child writes
      await expect(
        new PublicationRepoImpl(failingBatchAt(db, fromEnd), "owner").saveIfUnchanged(publishing, next),
      ).rejects.toThrow();
      expect(await repo.find("p1")).toEqual(publishing);
      expect(await count(db, "SELECT COUNT(*) AS n FROM social_posts")).toBe(0);
    }
    const saved: Publication | null = await repo.saveIfUnchanged(publishing, next);
    expect(saved).toEqual({ ...next, version: 1 });
    expect(await repo.find("p1")).toEqual({ ...next, version: 1 });
    expect(await count(db, "SELECT COUNT(*) AS n FROM social_posts WHERE publication_id = 'p1'")).toBe(1);
  });
});

describe("PublicationRepoImpl targeted queries", () => {
  it("finds due scheduled posts and stale publishing posts without loading every post", async () => {
    const db: Database = await openNodeSql(":memory:");
    const repo: PublicationRepoImpl = new PublicationRepoImpl(db, "owner");
    const now: number = T0 + 60 * 60_000;
    await repo.save(publication("due-b", { status: "scheduled", scheduledAt: now - 1 }));
    await repo.save(publication("due-a", { status: "scheduled", scheduledAt: now - 1 }));
    await repo.save(publication("due-old", { status: "scheduled", scheduledAt: now - 10 }));
    await repo.save(publication("later", { status: "scheduled", scheduledAt: now + 1 }));
    await repo.save(publication("draft", { scheduledAt: now - 10 }));
    expect(await repo.hasDueOrStale(T0, stalePublishingCutoff(T0))).toBe(false);
    expect(await repo.dueScheduledIds(now)).toEqual(["due-old", "due-a", "due-b"]);
    expect(await repo.hasDueOrStale(now, stalePublishingCutoff(now))).toBe(true);

    const fresh: Publication = publication("fresh", { status: "publishing", updatedAt: now - STALE_PUBLISHING_MS });
    const stuck: Publication = publication("stuck", {
      status: "publishing",
      updatedAt: now - STALE_PUBLISHING_MS - 1,
      results: [{ platform: "instagram", ok: true, id: "ig-1" }],
    });
    await repo.save(fresh);
    await repo.save(stuck);
    expect(await repo.findStalePublishing(stalePublishingCutoff(now))).toEqual([stuck]);
    expect(await repo.hasDueOrStale(T0, stalePublishingCutoff(now))).toBe(true);
  });

  it("reads used media IDs by publication status", async () => {
    const db: Database = await openNodeSql(":memory:");
    const repo: PublicationRepoImpl = new PublicationRepoImpl(db, "owner");
    await repo.save(publication("pub", { status: "published", resultIds: ["a", "shared"] }));
    await repo.save(publication("draft", { resultIds: ["b", "shared"] }));
    await repo.save(publication("failed", { status: "failed", resultIds: ["c"] }));
    expect([...(await repo.assetIds())].sort()).toEqual(["a", "b", "c", "shared"]);
    expect([...(await repo.assetIds({ notStatus: "published" }))].sort()).toEqual(["b", "c", "shared"]);
    expect([...(await repo.assetIds({ status: "published" }))].sort()).toEqual(["a", "shared"]);
    expect([...(await repo.assetIds({ status: "published", exceptPublicationId: "pub" }))]).toEqual([]);
  });

  it("lists the results of given candidates only, newest first", async () => {
    const db: Database = await openNodeSql(":memory:");
    const results: ResultRepoImpl = new ResultRepoImpl(db, "owner");
    const add: (id: string, candidateId: string | null, createdAt: number) => Promise<void> = (
      id,
      candidateId,
      createdAt,
    ) => results.save({ id, candidateId, mediaIndex: 0, file: `results/${id}.jpg`, status: "good", createdAt });
    await add("a1", "idea-a", 1);
    await add("a2", "idea-a", 3);
    await add("b1", "idea-b", 2);
    await add("c1", "idea-c", 4);
    await add("direct", null, 5);
    expect((await results.listByCandidates(["idea-a", "idea-b"])).map((result) => result.id)).toEqual([
      "a2",
      "b1",
      "a1",
    ]);
    expect(await results.listByCandidates([])).toEqual([]);
  });

  it("hot filters use indexes (EXPLAIN QUERY PLAN)", async () => {
    const db: Database = await openNodeSql(":memory:");
    const planOf: (sql: string, ...params: SqlValue[]) => Promise<string> = async (sql, ...params) =>
      ((await db.all(`EXPLAIN QUERY PLAN ${sql}`, ...params)) as { detail: string }[])
        .map((row) => row.detail)
        .join(" | ");
    const duePlan: string = await planOf(
      "SELECT id FROM studio_publications WHERE status = ? AND scheduled_at <= ? ORDER BY scheduled_at, id",
      "scheduled",
      0,
    );
    expect(duePlan).toContain("studio_publications_status_scheduled");
    const stalePlan: string = await planOf(
      "SELECT id FROM studio_publications WHERE status = ? AND updated_at < ?",
      "publishing",
      0,
    );
    expect(stalePlan).toContain("studio_publications_status_updated");
    const byCandidatePlan: string = await planOf(
      "SELECT id FROM studio_idea_assets WHERE candidate_id IN (?, ?) ORDER BY created_at DESC, id",
      "a",
      "b",
    );
    expect(byCandidatePlan).toContain("studio_idea_assets_candidate");
  });
});

describe("PublicationRepoImpl reading rows", () => {
  it("rejects a value the domain cannot hold instead of passing it on", async () => {
    const db: Database = await openNodeSql(":memory:");
    const repo: PublicationRepoImpl = new PublicationRepoImpl(db, "owner");
    await repo.save(publication("p1", { hashtags: ["a", "b"], collaborators: ["c"], format: PublicationFormat.REEL }));
    expect(await repo.find("p1")).toMatchObject({ hashtags: ["a", "b"], collaborators: ["c"], format: "reel" });

    await db.run("UPDATE studio_publications SET status = 'lost' WHERE id = 'p1'");
    await expect(repo.find("p1")).rejects.toThrow('Publication p1: invalid status "lost"');
    await db.run("UPDATE studio_publications SET status = 'draft', mode = 'later' WHERE id = 'p1'");
    await expect(repo.find("p1")).rejects.toThrow('invalid mode "later"');
    await db.run("UPDATE studio_publications SET mode = 'now', format = 'gif' WHERE id = 'p1'");
    await expect(repo.find("p1")).rejects.toThrow('invalid format "gif"');
    await db.run("UPDATE studio_publications SET format = NULL, hashtags = '[1]' WHERE id = 'p1'");
    await expect(repo.find("p1")).rejects.toThrow("invalid hashtags");
    await db.run("UPDATE studio_publications SET hashtags = '[]', collaborators = 'nope' WHERE id = 'p1'");
    await expect(repo.find("p1")).rejects.toThrow("invalid collaborators");
    await db.run("UPDATE studio_publications SET collaborators = '[]' WHERE id = 'p1'");
    // Which networks exist is up to the plugins, not to this table.
    await db.run(
      "UPDATE studio_publication_targets SET platform = 'myspace' WHERE publication_id = 'p1' AND platform = 'facebook'",
    );
    await expect(repo.find("p1")).resolves.toMatchObject({ platforms: ["instagram", "myspace"] });
  });
});
