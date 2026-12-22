import type { KeyInfo } from "@/shared/types";
import type { SocialConnection } from "./social-connection";

/** One integration (server plugin) and this account's state: GET /api/integrations. */
export type Integration = {
  id: string;
  name: string;
  category: "social" | "ai";
  description: string;
  docsUrl: string | null;
  capabilities: string[];
  enabled: boolean;
  keys: KeyInfo[];
  connection: SocialConnection | null;
  connectHint: string | null;
  /** The operator only: the webhook address to register with the provider. */
  webhook: { callbackUrl: string; ready: boolean } | null;
};
