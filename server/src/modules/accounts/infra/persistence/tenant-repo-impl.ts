import type { Database, SqlRow } from "@/modules/shared/infra/persistence/model/database";
import type { Tenant } from "@/modules/accounts/domain/entity/tenant";
import type { TenantRepo } from "@/modules/accounts/domain/port/tenant-repo";

export class TenantRepoImpl implements TenantRepo {
  constructor(private db: Database) {}
  async find(id: string): Promise<Tenant | null> {
    const row: SqlRow | undefined = await this.db.get(
      "SELECT id, name, keys_version, created_at FROM tenants WHERE id = ?",
      id,
    );
    return row
      ? {
          id: String(row.id),
          name: String(row.name),
          keysVersion: Number(row.keys_version ?? 0),
          createdAt: Number(row.created_at),
        }
      : null;
  }
  async listIds(): Promise<string[]> {
    return (await this.db.all("SELECT id FROM tenants ORDER BY created_at, id")).map((row) => String(row.id));
  }
}
