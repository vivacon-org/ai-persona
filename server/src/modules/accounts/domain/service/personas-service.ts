import type { Clock } from "@/modules/shared/domain/port/clock";
import { AuthError } from "@/modules/shared/domain/valueobject/auth-error";
import type { Persona } from "@/modules/accounts/domain/entity/persona";
import type { AuthCrypto } from "@/modules/accounts/domain/port/auth-crypto";
import type { PersonaRepo } from "@/modules/accounts/domain/port/persona-repo";
import { LEGACY_PERSONA_ID } from "@/modules/accounts/domain/valueobject/legacy-persona";
import { MAX_PERSONAS, PERSONA_NAME_MAX, type PersonaInfo } from "@/modules/accounts/domain/valueobject/persona-info";
import type { PersonaKeyService } from "./persona-key-service";

function checkName(raw: string): string {
  const name: string = raw.trim();
  if (!name) throw new AuthError("Give the persona a name", 400);
  if (name.length > PERSONA_NAME_MAX) throw new AuthError(`Use at most ${PERSONA_NAME_MAX} characters`, 400);
  return name;
}

/** The personas of one account. Nothing is shared between them but the AI keys. */
export class PersonasService {
  constructor(
    private personaRepo: PersonaRepo,
    private personaKeyService: PersonaKeyService,
    private authCrypto: AuthCrypto,
    private clock: Clock,
  ) {}

  async list(userId: string): Promise<PersonaInfo[]> {
    return (await this.personaRepo.listForUser(userId)).map(({ id, name }) => ({ id, name }));
  }

  /** Makes a persona with the AI keys of `fromPersonaId` (the open one) and returns its id. */
  async create(userId: string, fromPersonaId: string, rawName: string): Promise<string> {
    const persona: Persona & { userId: string } = {
      id: this.authCrypto.newId("t_"),
      userId,
      name: checkName(rawName),
      keysVersion: 0,
      createdAt: this.clock.now(),
    };
    if (!(await this.personaRepo.create(persona, MAX_PERSONAS)))
      throw new AuthError(`An account can have ${MAX_PERSONAS} personas at most`, 409);
    await this.personaKeyService.copyShared(fromPersonaId, persona.id);
    return persona.id;
  }

  async rename(userId: string, id: string, rawName: string): Promise<void> {
    const name: string = checkName(rawName);
    await this.requireOwn(userId, id);
    await this.personaRepo.rename(id, name);
  }

  /** Refuses the open persona (so one always stays) and the server's own first one (its local tools and files). */
  async requireDeletable(userId: string, openId: string, id: string): Promise<void> {
    await this.requireOwn(userId, id);
    if (id === openId) throw new AuthError("This persona is open. Open another one first, then delete it.", 409);
    if (id === LEGACY_PERSONA_ID)
      throw new AuthError(
        "This is the server's first persona. The watermark tool and the server's own files belong to it, so it cannot be deleted.",
        409,
      );
  }

  /** Deletes the persona itself; its data and files are the platform's work (PersonaEraser). */
  async remove(userId: string, openId: string, id: string): Promise<void> {
    await this.requireDeletable(userId, openId, id);
    if (!(await this.personaRepo.remove(id, userId, openId, this.clock.now())))
      throw new AuthError("Unknown persona", 404);
  }

  /** The same answer for a persona of somebody else and one that does not exist. */
  async requireOwn(userId: string, id: string): Promise<void> {
    if ((await this.personaRepo.find(id))?.userId !== userId) throw new AuthError("Unknown persona", 404);
  }
}
