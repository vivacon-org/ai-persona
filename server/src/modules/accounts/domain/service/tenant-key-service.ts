import type { Clock } from "@/modules/shared/domain/port/clock";
import type { Log } from "@/modules/shared/domain/port/logger";
import { AuthError } from "@/modules/shared/domain/valueobject/auth-error";
import type { SecretCipher } from "@/modules/accounts/domain/port/secret-cipher";
import type { TenantKeyRepo } from "@/modules/accounts/domain/port/tenant-key-repo";
import type { TenantRepo } from "@/modules/accounts/domain/port/tenant-repo";
import { TENANT_KEY_MAX, type TenantKeyDef } from "@/modules/accounts/domain/valueobject/tenant-key-def";
import type { TenantKeyInfo } from "@/modules/accounts/domain/valueobject/tenant-key-info";
import type { TenantKeys } from "@/modules/accounts/domain/valueobject/tenant-keys";

/**
 * The tenant's own third-party API keys: encrypted at rest, bound to the tenant, shown back only as hints. Each persona
 * holds its own copy of a shared key, so reading keys never leaves the tenant.
 */
export class TenantKeyService {
  constructor(
    private tenantKeyRepo: TenantKeyRepo,
    private tenantRepo: Pick<TenantRepo, "siblingIds">,
    private cipher: SecretCipher,
    private clock: Clock,
    private log: Log,
    /** The keys a tenant may store (every plugin's credential fields). */
    private defs: readonly TenantKeyDef[],
  ) {}

  /** Hints for Settings: never the secret itself. */
  async list(tenantId: string): Promise<TenantKeyInfo[]> {
    const values: TenantKeys = await this.values(tenantId);
    return this.defs.map((def) => {
      const value: string = values[def.name] ?? "";
      return {
        name: def.name,
        label: def.label,
        secret: def.secret,
        group: def.group,
        shared: def.shared,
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
    for (const def of this.defs) {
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

  /**
   * Saves (a value) or removes (null) keys in one transaction, so a reader never sees half of a change. A shared key
   * changes for every persona of the account. Returns the tenants that changed.
   */
  async update(tenantId: string, values: Readonly<Record<string, string | null>>): Promise<string[]> {
    const entries = Object.entries(values).map(([name, raw]) => ({ def: this.requireDef(name), raw }));
    const siblings: string[] = entries.some(({ def }) => def.shared) ? await this.tenantRepo.siblingIds(tenantId) : [];
    const changes: Record<string, Record<string, string | null>> = {};
    for (const { def, raw } of entries)
      for (const target of new Set(def.shared ? [tenantId, ...siblings] : [tenantId]))
        (changes[target] ??= {})[def.name] = raw === null ? null : await this.encrypt(target, def, raw);
    await this.tenantKeyRepo.update(changes, this.clock.now());
    return Object.keys(changes);
  }

  /** Gives a new persona the account's shared keys. */
  async copyShared(fromTenantId: string, toTenantId: string): Promise<void> {
    const values: TenantKeys = await this.values(fromTenantId);
    const copied: Record<string, string> = {};
    for (const def of this.defs) {
      const value: string | undefined = values[def.name];
      if (def.shared && value) copied[def.name] = await this.encrypt(toTenantId, def, value);
    }
    if (Object.keys(copied).length) await this.tenantKeyRepo.update({ [toTenantId]: copied }, this.clock.now());
  }

  private async encrypt(tenantId: string, def: TenantKeyDef, raw: string): Promise<string> {
    const value: string = raw.trim();
    if (!value) throw new AuthError("Enter a value, or remove the key", 400);
    if (value.length > TENANT_KEY_MAX) throw new AuthError(`Too long: ${TENANT_KEY_MAX} characters at most`, 400);
    if (/[\s\x00-\x1f\x7f]/.test(value)) throw new AuthError("Keys never contain spaces or line breaks", 400);
    return this.cipher.encrypt(value, context(tenantId, def.name));
  }

  private requireDef(name: string): TenantKeyDef {
    const def: TenantKeyDef | undefined = this.defs.find((item) => item.name === name);
    if (!def) throw new AuthError("Unknown key", 404);
    return def;
  }
}

function context(tenantId: string, name: string): string {
  return `tenant-key:${tenantId}:${name}`;
}
