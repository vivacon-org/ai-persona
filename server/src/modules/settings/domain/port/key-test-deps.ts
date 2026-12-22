export type KeyTestDeps = {
  metaClient: { check(): Promise<string> };
  youtubeClient: { check(): Promise<string> };
  tiktokClient: { check(): Promise<string> };
  geminiClient: { check(): Promise<string> };
  /** The tenant's image model (Cloudflare Workers AI), or null when its keys are not set. */
  imageGenerator?: { check?(): Promise<string> } | null;
};
