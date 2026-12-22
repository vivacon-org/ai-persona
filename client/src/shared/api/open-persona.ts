import type { AuthStatus, JsonValue, Persona } from "@/shared/types";

/** Another tab opened a different persona: the server refused a request of this page. */
export const PERSONA_CHANGED_EVENT = "aip:persona-changed";
/** The account's personas changed (a new name): App reads them again. */
export const PERSONAS_EVENT = "aip:personas";

let open: Persona | null = null;
let several: boolean = false;

/** Remembers which persona this page shows: the first one it is told, until it is loaded again or logs out. */
export function showPersona(auth: AuthStatus): void {
  const id: string | null = auth.personas.some((persona) => persona.id === open?.id)
    ? (open?.id ?? null)
    : auth.personaId;
  open = auth.personas.find((persona) => persona.id === id) ?? null;
  several = auth.personas.length > 1;
}

export function openPersona(): Persona | null {
  return open;
}

/** The open persona's name when there is more than one to mix up, else null. */
export function personaToName(): string | null {
  return several && open ? open.name : null;
}

/** Tells the server which persona the page shows, so it can refuse when another one is open by now. */
export function personaHeaders(): Record<string, string> {
  return open ? { "X-Persona": open.id } : {};
}

export function reportPersonaChange(status: number, data: JsonValue): void {
  if (status === 409 && data && typeof data === "object" && !Array.isArray(data) && data.code === "PERSONA_CHANGED")
    dispatchEvent(new Event(PERSONA_CHANGED_EVENT));
}
