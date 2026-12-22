export type KeyInfo = {
  name: string;
  label: string;
  secret: boolean;
  group: "meta" | "youtube" | "tiktok" | "gemini" | "cloudflare";
  set: boolean;
  hint: string;
};
