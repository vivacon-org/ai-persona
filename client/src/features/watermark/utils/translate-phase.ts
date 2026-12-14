import { I18N_KEYS, tr, translateExternalText } from "@/shared/i18n";

export function translatePhase(phase: string): string {
  const starting: RegExpMatchArray | null = /^Starting (.+) watermark script$/.exec(phase);
  if (starting?.[1]) return tr(I18N_KEYS.STARTING_VALUE1_WATERMARK_SCRIPT, { value1: starting[1] });
  const using: RegExpMatchArray | null = /^Using (.+) static script$/.exec(phase);
  if (using?.[1]) return tr(I18N_KEYS.USING_VALUE1_STATIC_SCRIPT, { value1: using[1] });
  const paused: RegExpMatchArray | null = /^Paused · static script available \((.+)\)$/.exec(phase);
  if (paused?.[1]) return tr(I18N_KEYS.PAUSED_STATIC_SCRIPT_AVAILABLE, { value1: paused[1] });
  return translateExternalText(phase);
}
