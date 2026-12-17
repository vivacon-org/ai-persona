import type { CustomWatermarkLogStep } from "./valueobject/custom-watermark-log-step";
import type { CustomWatermarkScript } from "./valueobject/custom-watermark-script";
import type { WatermarkScriptVersion } from "./valueobject/watermark-script-version";

export type { CustomWatermarkLogStep, CustomWatermarkScript };

export const CUSTOM_WATERMARK_STEP_PREFIX: "WATERMARK_STEP " = "WATERMARK_STEP ";

export function defaultLogCollapsesFor(name: string): CustomWatermarkLogStep[] {
  return [
    { id: "inspect", title: "Inspect media" },
    { id: "detect", title: `Detect ${name} watermark` },
    { id: "render", title: "Remove watermark" },
    { id: "verify", title: "Verify clean output" },
    { id: "publish", title: "Save output" },
  ];
}

export const CUSTOM_WATERMARK_SCRIPTS: readonly CustomWatermarkScript[] = [
  {
    id: "01",
    name: "Gemini",
    scriptFile: "server/src/modules/watermark/scripts/gemini/gemini-v2.mjs",
    version: 2,
    versions: [
      { version: 2, scriptFile: "server/src/modules/watermark/scripts/gemini/gemini-v2.mjs" },
      { version: 1, scriptFile: "server/src/modules/watermark/scripts/gemini/gemini-v1.mjs" },
    ],
    source: "builtin",
    description:
      "Google Flow / Gemini translucent sparkle watermark in the bottom-right corner (video & image up to 4K).",
    createdAt: null,
    logCollapses: defaultLogCollapsesFor("Gemini"),
  },
];

export function findCustomWatermarkScript(
  id: string,
  scripts: readonly CustomWatermarkScript[] = CUSTOM_WATERMARK_SCRIPTS,
): CustomWatermarkScript | undefined {
  return scripts.find((script) => script.id === id);
}

export function watermarkScriptVersions(script: CustomWatermarkScript): readonly WatermarkScriptVersion[] {
  return script.versions?.length ? script.versions : [{ version: script.version ?? 1, scriptFile: script.scriptFile }];
}

export function parseCustomWatermarkStep(line: string): { id: string; message: string } | null {
  if (!line.startsWith(CUSTOM_WATERMARK_STEP_PREFIX)) return null;
  try {
    const event: { id?: string; message?: string } | null = JSON.parse(line.slice(CUSTOM_WATERMARK_STEP_PREFIX.length));
    if (typeof event?.id === "string" && typeof event?.message === "string")
      return { id: event.id, message: event.message };
  } catch {}
  return null;
}
