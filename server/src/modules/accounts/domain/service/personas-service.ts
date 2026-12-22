import type { Clock } from "@/modules/shared/domain/port/clock";
import { AuthError } from "@/modules/shared/domain/valueobject/auth-error";
import type { Tenant } from "@/modules/accounts/domain/entity/tenant";
import type { AuthCrypto } from "@/modules/accounts/domain/port/auth-crypto";
import type { TenantRepo } from "@/modules/accounts/domain/port/tenant-repo";
import { LEGACY_TENANT_ID } from "@/modules/accounts/domain/valueobject/legacy-tenant";
import { MAX_PERSONAS, PERSONA_NAME_MAX, type PersonaInfo } from "@/modules/accounts/domain/valueobject/persona-info";
import type { TenantKeyService } from "./tenant-key-service";

function checkName(raw: string): string {
  const name: string = raw.trim();
  if (!name) throw new AuthError("Give the persona a name", 400);
  if (name.length > PERSONA_NAME_MAX) throw new AuthError(`Use at most ${PERSONA_NAME_MAX} characters`, 400);
  return name;
}

/** The personas of one account. Each is a tenant of its own, so nothing is shared between them but the AI keys. */
export class PersonasService {
  constructor(
    private tenantRepo: TenantRepo,
    private tenantKeyService: TenantKeyService,
    private authCrypto: AuthCrypto,
    private clock: Clock,
  ) {}

  async list(userId: string): Promise<PersonaInfo[]> {
    return (await this.tenantRepo.listForUser(userId)).map(({ id, name }) => ({ id, name }));
  }

  /** Makes a persona with the AI keys of `fromTenantId` (the open one) and returns its id. */
  async create(userId: string, fromTenantId: string, rawName: string): Promise<string> {
    const tenant: Tenant & { userId: string } = {
      id: this.authCrypto.newId("t_"),
      userId,
      name: checkName(rawName),
      keysVersion: 0,
      createdAt: this.clock.now(),
    };
    if (!(await this.tenantRepo.create(tenant, MAX_PERSONAS)))
      throw new AuthError(`An account can have ${MAX_PERSONAS} personas at most`, 409);
    await this.tenantKeyService.copyShared(fromTenantId, tenant.id);
    return tenant.id;
  }

  async rename(userId: string, id: string, rawName: string): Promise<void> {
    const name: string = checkName(rawName);
    await this.requireOwn(userId, id);
    await this.tenantRepo.rename(id, name);
  }

  /** Refuses the open persona (so one always stays) and the server's own first one (its local tools and files). */
  async requireDeletable(userId: string, openId: string, id: string): Promise<void> {
    await this.requireOwn(userId, id);
    if (id === openId) throw new AuthError("This persona is open. Open another one first, then delete it.", 409);
    if (id === LEGACY_TENANT_ID)
      throw new AuthError(
        "This is the server's first persona. The watermark tool and the server's own files belong to it, so it cannot be deleted.",
        409,
      );
  }

  /** Deletes the persona itself; its data and files are the platform's work (TenantEraser). */
  async remove(userId: string, openId: string, id: string): Promise<void> {
    await this.requireDeletable(userId, openId, id);
    if (!(await this.tenantRepo.remove(id, userId, openId, this.clock.now())))
      throw new AuthError("Unknown persona", 404);
  }

  /** The same answer for a persona of somebody else and one that does not exist. */
  async requireOwn(userId: string, id: string): Promise<void> {
    if ((await this.tenantRepo.find(id))?.userId !== userId) throw new AuthError("Unknown persona", 404);
  }
}
