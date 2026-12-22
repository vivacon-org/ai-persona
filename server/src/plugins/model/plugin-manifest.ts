import type { CredentialField } from "./credential-field";
import type { PluginCapability } from "./plugin-capability";
import type { PluginCategory } from "./plugin-category";
import type { PluginOAuth } from "./plugin-oauth";

/** A plugin's static description: what the Integrations page shows and what the core may ask of it. */
export type PluginManifest = {
  /** Stable, lowercase id: the URL segment and the key of the persona's on/off switch. */
  id: string;
  name: string;
  category: PluginCategory;
  description: string;
  docsUrl?: string;
  /** Values the customer can paste; empty for a plugin that only links through OAuth. */
  credentials: readonly CredentialField[];
  oauth?: PluginOAuth;
  capabilities: readonly PluginCapability[];
};
