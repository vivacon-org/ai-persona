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
