import { locale } from "@/shared/i18n";

/** "Fri, 26 Dec, 19:00" on the clock the user planned with. */
export function slotLabel(at: number, timeZone: string): string {
  return new Date(at).toLocaleString(locale(), {
    timeZone,
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}
