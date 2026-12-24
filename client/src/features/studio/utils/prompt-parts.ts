const PART_TITLE: RegExp = /^=== PART \d+ OF \d+ ===\n/m;

/** The prompts in a saved prompt: one, or one per part when the video is longer than one Flow clip. */
export function splitPrompt(prompt: string): string[] {
  if (!PART_TITLE.test(prompt)) return [prompt];
  return prompt
    .split(PART_TITLE)
    .map((part) => part.trim())
    .filter(Boolean);
}

/** The saved form of the parts, with the same title lines as the server writes. */
export function joinPrompt(parts: string[]): string {
  if (parts.length === 1) return parts[0] ?? "";
  return parts.map((part, index) => `=== PART ${index + 1} OF ${parts.length} ===\n${part.trim()}`).join("\n\n");
}
