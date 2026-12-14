import { I18N_KEYS, tr } from "@/shared/i18n";
export function ago(timestampMs: number): string {
  const minutes: number = Math.round((Date.now() - timestampMs) / 60_000);
  if (minutes < 60) return tr(I18N_KEYS.VALUE1_M_AGO, { value1: minutes });
  const hours: number = Math.round(minutes / 60);
  return hours < 48
    ? tr(I18N_KEYS.VALUE1_H_AGO, { value1: hours })
    : tr(I18N_KEYS.VALUE1_D_AGO, { value1: Math.round(hours / 24) });
}
