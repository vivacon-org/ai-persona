export type KeyInfo = {
  name: string;
  label: string;
  secret: boolean;
  group: "meta" | "gemini" | "antigravity";
  set: boolean;
  hint: string;
};
