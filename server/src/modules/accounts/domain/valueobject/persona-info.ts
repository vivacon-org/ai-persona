/** One of the user's personas, for the switcher. */
export type PersonaInfo = { id: string; name: string };

export const PERSONA_NAME_MAX = 80;
/**
 * Personas per account. Each one adds hourly background work (trends, numbers, comments) whether or not anyone opens
 * it, and sign-up is free, so an account cannot make them without end. Our own choice: raise it when somebody needs more.
 */
export const MAX_PERSONAS = 10;
