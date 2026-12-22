/** One value a customer pastes for a plugin. Stored encrypted per persona (persona_keys) under `name`. */
export type CredentialField = {
  /** The stored key name, unique across all plugins (e.g. "GEMINI_API_KEY"). */
  name: string;
  /** English label, translated in the browser when the catalog has it. */
  label: string;
  /** Secrets are shown back as a hint only (last 4 characters); ids are shown in full. */
  secret: boolean;
};
