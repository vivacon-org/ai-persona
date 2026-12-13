/** Small key/value store (login, app settings, persona). */
export interface SettingsStore {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
  delete(key: string): Promise<void>;
  /** All keys that start with prefix, in one read. */
  list(prefix: string): Promise<Record<string, string>>;
}
