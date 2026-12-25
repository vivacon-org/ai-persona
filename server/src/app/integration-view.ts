import type { PersonaKeyInfo } from "@/modules/accounts";
import type { BrowserStatus } from "@/modules/browser";
import type { SocialConnection } from "@/modules/settings";
import type { PluginCapability } from "@/plugins/model/plugin-capability";
import type { PluginCategory } from "@/plugins/model/plugin-category";

/** One plugin as the Integrations page sees it: its manifest and this persona's state. Never a secret. */
export type IntegrationView = {
  id: string;
  name: string;
  category: PluginCategory;
  description: string;
  docsUrl: string | null;
  capabilities: readonly PluginCapability[];
  enabled: boolean;
  /** The plugin's credential fields: set or not, and a hint (last 4 characters of a secret). */
  keys: PersonaKeyInfo[];
  /** The OAuth link (Connect button), or null for a plugin without OAuth. */
  connection: SocialConnection | null;
  /** What linking does, shown under the Connect button. */
  connectHint: string | null;
  /** How the user's own browser is, for a plugin that works in it; null for the others. */
  browser: BrowserStatus | null;
  /** The operator only: the webhook address to register with the provider, and whether the server is set up for it. */
  webhook: { callbackUrl: string; ready: boolean } | null;
};
