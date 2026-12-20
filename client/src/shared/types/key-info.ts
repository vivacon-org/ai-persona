export type KeyInfo = {
  name: string;
  label: string;
  secret: boolean;
  group: "meta" | "youtube" | "gemini" | "antigravity";
  set: boolean;
  hint: string;
};
