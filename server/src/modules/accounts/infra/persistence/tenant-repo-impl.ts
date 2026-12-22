import type { Database, SqlRow } from "@/modules/shared/infra/persistence/model/database";
import type { Tenant } from "@/modules/accounts/domain/entity/tenant";
import type { TenantRepo } from "@/modules/accounts/domain/port/tenant-repo";

export class TenantRepoImpl implements TenantRepo {
  constructor(private db: Database) {}
  async find(id: string): Promise<Tenant | null> {
    const row: SqlRow | undefined = await this.db.get(
      "SELECT id, user_id, name, keys_version, created_at FROM tenants WHERE id = ?",
      id,
    );
    return row ? toTenant(row) : null;
  }
  async listIds(): Promise<string[]> {
    return (await this.db.all("SELECT id FROM tenants ORDER BY created_at, id")).map((row) => String(row.id));
  }
  async listForUser(userId: string): Promise<Tenant[]> {
    const rows: SqlRow[] = await this.db.all(
      "SELECT id, user_id, name, keys_version, created_at FROM tenants WHERE user_id = ? ORDER BY created_at, id",
      userId,
    );
    return rows.map(toTenant);
  }
  async create(tenant: Tenant & { userId: string }, max: number): Promise<boolean> {
    const row: SqlRow | undefined = await this.db.get(
      `INSERT INTO tenants (id, user_id, name, keys_version, created_at)
       SELECT ?, ?, ?, ?, ? WHERE (SELECT COUNT(*) FROM tenants WHERE user_id = ?) < ? RETURNING id`,
      tenant.id,
      tenant.userId,
      tenant.name,
      tenant.keysVersion,
      tenant.createdAt,
      tenant.userId,
      max,
    );
    return Boolean(row);
  }
  async rename(id: string, name: string): Promise<void> {
    await this.db.run("UPDATE tenants SET name = ? WHERE id = ?", name, id);
  }
  async remove(id: string, userId: string, keepId: string, now: number): Promise<boolean> {
    // The first statement decides, the others only run on what it wrote (one transaction).
    const [removed] = await this.db.batch([
      {
        sql: `INSERT INTO deleted_tenants (tenant_id, deleted_at)
          SELECT gone.id, ? FROM tenants gone JOIN tenants kept ON kept.user_id = gone.user_id AND kept.id <> gone.id
          WHERE gone.id = ? AND gone.user_id = ? AND kept.id = ?`,
        params: [now, id, userId, keepId],
      },
      {
        sql: "DELETE FROM tenants WHERE id = ? AND id IN (SELECT tenant_id FROM deleted_tenants)",
        params: [id],
      },
      ...["sessions", "users"].map((table) => ({
        sql: `UPDATE ${table} SET tenant_id = ? WHERE tenant_id = ? AND tenant_id IN (SELECT tenant_id FROM deleted_tenants)`,
        params: [keepId, id],
      })),
    ]);
    return Boolean(removed);
  }
  async listDeleted(): Promise<{ id: string; deletedAt: number }[]> {
    const rows: SqlRow[] = await this.db.all(
      "SELECT tenant_id, deleted_at FROM deleted_tenants ORDER BY deleted_at, tenant_id",
    );
    return rows.map((row) => ({ id: String(row.tenant_id), deletedAt: Number(row.deleted_at) }));
  }
  async forgetDeleted(id: string): Promise<void> {
    await this.db.run("DELETE FROM deleted_tenants WHERE tenant_id = ?", id);
  }
  async siblingIds(id: string): Promise<string[]> {
    const rows: SqlRow[] = await this.db.all(
      "SELECT id FROM tenants WHERE id = ? OR user_id = (SELECT user_id FROM tenants WHERE id = ?) ORDER BY created_at, id",
      id,
      id,
    );
    return rows.map((row) => String(row.id));
  }
}

const toTenant: (row: SqlRow) => Tenant = (row: SqlRow): Tenant => ({
  id: String(row.id),
  userId: row.user_id === null || row.user_id === undefined ? null : String(row.user_id),
  name: String(row.name),
  keysVersion: Number(row.keys_version ?? 0),
  createdAt: Number(row.created_at),
});
