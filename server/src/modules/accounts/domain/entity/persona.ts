/**
 * An isolated workspace with its own character and social accounts: every data row, media file and API key belongs to
 * exactly one. (Its look and gallery alone are modules/character.)
 */
export type Persona = {
  id: string;
  /** The account it belongs to; null for the owner persona before its account is made. */
  userId: string | null;
  /** The persona's name, as the user typed it. */
  name: string;
  /** Bumped whenever an API key changes, so every copy of the app rebuilds that persona's clients. */
  keysVersion: number;
  createdAt: number;
};
