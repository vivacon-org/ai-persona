import { locale } from "@/shared/i18n";
export const compact: (value: number) => string = (value: number) =>
  Intl.NumberFormat(locale(), { notation: "compact", maximumFractionDigits: 1 }).format(value);
