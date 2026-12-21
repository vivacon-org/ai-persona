import { I18N_KEYS, tr } from "@/shared/i18n";
export const CUSTOM_WATERMARK_STEP_PREFIX = "WATERMARK_STEP ";

export type CustomWatermarkLogStep = {
  readonly id: string;
  readonly title: string;
};

export type CustomWatermarkScriptVersion = { version: number; scriptFile: string };

export type CustomWatermarkScript = {
  readonly id: string;
  readonly name: string;
  readonly scriptFile: string;
  readonly source?: "builtin" | "exported";
  readonly version?: number;
  readonly versions?: readonly CustomWatermarkScriptVersion[];
  readonly description?: string;
  readonly createdAt?: string | null;
  readonly updatedAt?: string | null;
  readonly logCollapses: readonly CustomWatermarkLogStep[];
};

export function defaultLogCollapsesFor(name: string): CustomWatermarkLogStep[] {
  return [
    { id: "inspect", title: tr(I18N_KEYS.INSPECT_MEDIA) },
    { id: "detect", title: tr(I18N_KEYS.DETECT_VALUE1_WATERMARK, { value1: name }) },
    { id: "render", title: tr(I18N_KEYS.REMOVE_WATERMARK) },
    { id: "verify", title: tr(I18N_KEYS.VERIFY_CLEAN_OUTPUT) },
    { id: "publish", title: tr(I18N_KEYS.SAVE_OUTPUT) },
  ];
}

export const CUSTOM_WATERMARK_SCRIPTS: readonly CustomWatermarkScript[] = [
  {
    id: "01",
    name: "Gemini",
    scriptFile: "server/src/modules/watermark/scripts/01-gemini/v2.mjs",
    version: 2,
    versions: [
      { version: 2, scriptFile: "server/src/modules/watermark/scripts/01-gemini/v2.mjs" },
      { version: 1, scriptFile: "server/src/modules/watermark/scripts/01-gemini/v1.mjs" },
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

export function watermarkScriptVersions(script: CustomWatermarkScript): readonly CustomWatermarkScriptVersion[] {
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
