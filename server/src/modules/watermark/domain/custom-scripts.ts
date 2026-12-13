export const CUSTOM_WATERMARK_STEP_PREFIX = "WATERMARK_STEP ";

export const CUSTOM_WATERMARK_SCRIPTS = [
  {
    id: "01",
    name: "Gemini",
    scriptFile: "server/src/modules/watermark/scripts/remove-google-flow-watermark.mjs",
    logCollapses: [
      { id: "inspect", title: "Inspect media" },
      { id: "detect", title: "Detect Gemini watermark" },
      { id: "render", title: "Remove watermark" },
      { id: "verify", title: "Verify clean output" },
      { id: "publish", title: "Save output" },
    ],
  },
] as const;

export type CustomWatermarkScript = (typeof CUSTOM_WATERMARK_SCRIPTS)[number];

export function findCustomWatermarkScript(id: string) {
  return CUSTOM_WATERMARK_SCRIPTS.find((script) => script.id === id);
}

export function parseCustomWatermarkStep(line: string): { id: string; message: string } | null {
  if (!line.startsWith(CUSTOM_WATERMARK_STEP_PREFIX)) return null;
  try {
    const event = JSON.parse(line.slice(CUSTOM_WATERMARK_STEP_PREFIX.length));
    if (typeof event?.id === "string" && typeof event?.message === "string") return event;
  } catch {}
  return null;
}
