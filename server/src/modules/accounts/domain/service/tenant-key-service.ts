import type { Clock } from "@/modules/shared/domain/port/clock";
import type { Log } from "@/modules/shared/domain/port/logger";
import { AuthError } from "@/modules/shared/domain/valueobject/auth-error";
import type { SecretCipher } from "@/modules/accounts/domain/port/secret-cipher";
import type { TenantKeyRepo } from "@/modules/accounts/domain/port/tenant-key-repo";
import {
  isTenantKeyName,
  TENANT_KEY_DEFS,
  TENANT_KEY_MAX,
  type TenantKeyDef,
  type TenantKeyName,
} from "@/modules/accounts/domain/valueobject/tenant-key-def";
import type { TenantKeyInfo } from "@/modules/accounts/domain/valueobject/tenant-key-info";
import type { TenantKeys } from "@/modules/accounts/domain/valueobject/tenant-keys";

/** The tenant's own third-party API keys: encrypted at rest, bound to the tenant, shown back only as hints. */
export class TenantKeyService {
  constructor(
    private tenantKeyRepo: TenantKeyRepo,
    private cipher: SecretCipher,
    private clock: Clock,
    private log: Log,
  ) {}

  /** Hints for Settings: never the secret itself. */
  async list(tenantId: string): Promise<TenantKeyInfo[]> {
    const values: TenantKeys = await this.values(tenantId);
    return TENANT_KEY_DEFS.map((def) => {
      const value: string = values[def.name] ?? "";
      return {
        name: def.name,
        label: def.label,
        secret: def.secret,
        group: def.group,
        set: Boolean(value),
        // Short secrets show no tail at all (4 of 12 characters would be a third of the secret).
        hint: !value ? "" : def.secret ? (value.length > 12 ? "…" + value.slice(-4) : "") : value,
      };
    });
  }

  /** Decrypted values for the tenant's clients. A value that no longer decrypts (APP_SECRET changed) counts as unset. */
  async values(tenantId: string): Promise<TenantKeys> {
    const stored: Record<string, string> = await this.tenantKeyRepo.list(tenantId);
    const out: TenantKeys = {};
    for (const def of TENANT_KEY_DEFS) {
      const encrypted: string | undefined = stored[def.name];
      if (!encrypted) continue;
      try {
        out[def.name] = await this.cipher.decrypt(encrypted, context(tenantId, def.name));
      } catch {
        this.log.warn(`API key ${def.name} could not be decrypted: enter it again in Settings`, { tenant: tenantId });
      }
    }
    return out;
  }

  async set(tenantId: string, name: string, raw: string): Promise<void> {
    const def: TenantKeyDef = requireDef(name);
    await this.tenantKeyRepo.set(tenantId, def.name, await this.encrypt(tenantId, def, raw), this.clock.now());
  }

  /** Several keys at once (a value saves, null removes), so a reader never sees half of a change. */
  async update(tenantId: string, values: Record<string, string | null>): Promise<void> {
    const changes: Record<string, string | null> = {};
    for (const [name, raw] of Object.entries(values)) {
      const def: TenantKeyDef = requireDef(name);
      changes[def.name] = raw === null ? null : await this.encrypt(tenantId, def, raw);
    }
    await this.tenantKeyRepo.update(tenantId, changes, this.clock.now());
  }

  private async encrypt(tenantId: string, def: TenantKeyDef, raw: string): Promise<string> {
    const value: string = raw.trim();
    if (!value) throw new AuthError("Enter a value, or remove the key", 400);
    if (value.length > TENANT_KEY_MAX) throw new AuthError(`Too long: ${TENANT_KEY_MAX} characters at most`, 400);
    if (/[\s\x00-\x1f\x7f]/.test(value)) throw new AuthError("Keys never contain spaces or line breaks", 400);
    return this.cipher.encrypt(value, context(tenantId, def.name));
  }

  async remove(tenantId: string, name: string): Promise<void> {
    await this.tenantKeyRepo.remove(tenantId, requireDef(name).name);
  }
}

function requireDef(name: string): TenantKeyDef {
  const def: TenantKeyDef | undefined = isTenantKeyName(name)
    ? TENANT_KEY_DEFS.find((item) => item.name === name)
    : undefined;
  if (!def) throw new AuthError("Unknown key", 404);
  return def;
}

function context(tenantId: string, name: TenantKeyName | string): string {
  return `tenant-key:${tenantId}:${name}`;
}
