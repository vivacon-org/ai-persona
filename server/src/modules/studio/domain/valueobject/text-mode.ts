/** Text shown on a video: none, the texts of the reference, or those plus a short hook and punchline of our own. */
export const TEXT_MODES = ["none", "reference", "catchy"] as const;
export type TextMode = (typeof TEXT_MODES)[number];
export const isTextMode: (text: string) => text is TextMode = (text: string): text is TextMode =>
  TEXT_MODES.some((mode) => mode === text);
