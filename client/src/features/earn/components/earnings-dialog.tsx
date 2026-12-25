import { FormDialog } from "@/shared/components";
import classes from "@/features/earn/styles/classes";
import type { Earning, Offer } from "@/features/earn/types";
import { money, monthName, thisMonth } from "@/features/earn/utils/earnings";
import { api } from "@/shared/api";
import { useBusy } from "@/shared/hooks";
import { I18N_KEYS, tr } from "@/shared/i18n";
import { joinClasses } from "@/shared/styles/join-classes";
import type { State } from "@/shared/types";
import { useState, type JSX } from "react";

/** What one offer paid, month by month. The user copies it from the shop or the brand; nothing reports it to us. */
export function EarningsDialog({
  offer,
  earnings,
  onClose,
  onSaved,
}: {
  offer: Offer;
  /** Of every offer: the last currency used is the best guess for this one. */
  earnings: Earning[];
  onClose: () => void;
  onSaved: () => void;
}): JSX.Element {
  const own: Earning[] = earnings.filter((earning) => earning.offerId === offer.id);
  const [month, setMonth]: State<string> = useState(thisMonth);
  const [currency, setCurrency]: State<string> = useState((own[0] ?? earnings[0])?.currency ?? "USD");
  const [amount, setAmount]: State<string> = useState("");
  const [error, setError]: State<string | null> = useState<string | null>(null);
  const [busy, run] = useBusy();

  function save(): void {
    setError(null);
    void run(
      "save",
      async () => {
        await api(`/api/offers/${offer.id}/earnings`, {
          method: "PUT",
          json: { month, currency, amount: amount.trim() ? Number(amount) : null },
        });
        onSaved();
      },
      setError,
    );
  }

  return (
    <FormDialog
      title={tr(I18N_KEYS.EARNED_WITH_VALUE1, { value1: offer.title })}
      action={tr(I18N_KEYS.SAVE)}
      error={error}
      busy={Boolean(busy)}
      onClose={onClose}
      onSubmit={save}
    >
      <div className={classes.earningFields}>
        <label>
          {tr(I18N_KEYS.MONTH)}
          <input type="month" value={month} onChange={(event) => setMonth(event.target.value)} />
        </label>
        <label>
          {tr(I18N_KEYS.CURRENCY)}
          <input
            value={currency}
            maxLength={3}
            autoCapitalize="characters"
            onChange={(event) => setCurrency(event.target.value.toUpperCase())}
          />
        </label>
        <label>
          {tr(I18N_KEYS.AMOUNT)}
          <input
            type="number"
            min="0"
            step="any"
            inputMode="decimal"
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
          />
        </label>
      </div>
      <p className={joinClasses(classes.small, classes.muted)}>{tr(I18N_KEYS.EARNINGS_HINT)}</p>
      {own.length > 0 && (
        <ul className={classes.earningList}>
          {own.map((earning) => (
            <li key={earning.month + earning.currency}>
              <span>{monthName(earning.month)}</span>
              <b>{money(earning.amount, earning.currency)}</b>
            </li>
          ))}
        </ul>
      )}
    </FormDialog>
  );
}
