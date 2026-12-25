import type { Earning } from "@/features/earn/types";
import { locale } from "@/shared/i18n";

/** Hundredths of a currency as people write it; currencies without cents (VND, JPY) show none. */
export function money(amount: number, currency: string): string {
  return new Intl.NumberFormat(locale(), { style: "currency", currency }).format(amount / 100);
}

/** One sum per currency, the largest first. Different currencies are never added together. */
export function totals(earnings: readonly Earning[]): string[] {
  const sums: Map<string, number> = new Map();
  for (const { currency, amount } of earnings) sums.set(currency, (sums.get(currency) ?? 0) + amount);
  return [...sums]
    .sort(([codeA, first], [codeB, second]) => second - first || codeA.localeCompare(codeB))
    .map(([currency, amount]) => money(amount, currency));
}

/** This month where the user is, as "2026-12". */
export function thisMonth(now: Date = new Date()): string {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
}

export function monthName(month: string): string {
  return new Date(`${month}-15T12:00:00`).toLocaleDateString(locale(), { month: "long", year: "numeric" });
}
