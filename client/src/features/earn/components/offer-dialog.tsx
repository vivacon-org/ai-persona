import classes from "@/features/earn/styles/classes";
import type { Offer, OfferInput, OfferKind } from "@/features/earn/types";
import { api } from "@/shared/api";
import { FormDialog, NativeSelect } from "@/shared/components";
import { useBusy } from "@/shared/hooks";
import { I18N_KEYS, tr } from "@/shared/i18n";
import { joinClasses } from "@/shared/styles/join-classes";
import type { State } from "@/shared/types";
import { useState, type JSX } from "react";

const EMPTY: OfferInput = { kind: "affiliate", title: "", url: "", details: "", code: "", shown: true };

/** Adds an offer, or changes the one given. */
export function OfferDialog({
  offer,
  onClose,
  onSaved,
}: {
  offer: Offer | null;
  onClose: () => void;
  onSaved: () => void;
}): JSX.Element {
  const [input, setInput]: State<OfferInput> = useState<OfferInput>(() => {
    const { kind, title, url, details, code, shown } = offer ?? EMPTY;
    return { kind, title, url, details, code, shown };
  });
  const [error, setError]: State<string | null> = useState<string | null>(null);
  const [busy, run] = useBusy();
  const patch = (changes: Partial<OfferInput>): void => setInput({ ...input, ...changes });

  function save(): void {
    setError(null);
    void run(
      "save",
      async () => {
        await api(offer ? `/api/offers/${offer.id}` : "/api/offers", { method: offer ? "PUT" : "POST", json: input });
        onSaved();
      },
      setError,
    );
  }

  return (
    <FormDialog
      title={offer ? tr(I18N_KEYS.EDIT_OFFER) : tr(I18N_KEYS.ADD_OFFER)}
      action={tr(I18N_KEYS.SAVE)}
      error={error}
      busy={Boolean(busy)}
      onClose={onClose}
      onSubmit={save}
    >
      <label>
        {tr(I18N_KEYS.OFFER_NAME)}
        <input value={input.title} maxLength={80} onChange={(event) => patch({ title: event.target.value })} />
      </label>
      <label>
        {tr(I18N_KEYS.OFFER_HOW_YOU_EARN)}
        <NativeSelect<OfferKind>
          value={input.kind}
          onChange={(kind) => patch({ kind })}
          options={[
            { value: "affiliate", label: tr(I18N_KEYS.OFFER_AFFILIATE_LONG) },
            { value: "sponsored", label: tr(I18N_KEYS.OFFER_SPONSORED_LONG) },
            { value: "own", label: tr(I18N_KEYS.OFFER_OWN_LONG) },
          ]}
        />
      </label>
      <label>
        {tr(I18N_KEYS.OFFER_LINK)}
        <input
          type="url"
          inputMode="url"
          placeholder="https://"
          value={input.url}
          maxLength={1000}
          onChange={(event) => patch({ url: event.target.value })}
        />
      </label>
      <label>
        {tr(I18N_KEYS.OFFER_FACTS)}
        <textarea
          rows={3}
          value={input.details}
          maxLength={300}
          onChange={(event) => patch({ details: event.target.value })}
        />
      </label>
      <p className={joinClasses(classes.small, classes.muted)}>{tr(I18N_KEYS.OFFER_FACTS_HINT)}</p>
      <label>
        {tr(I18N_KEYS.OFFER_CODE)}
        <input value={input.code} maxLength={40} onChange={(event) => patch({ code: event.target.value })} />
      </label>
      <label className={classes.check}>
        <input type="checkbox" checked={input.shown} onChange={(event) => patch({ shown: event.target.checked })} />
        {tr(I18N_KEYS.OFFER_SHOW_ON_PAGE)}
      </label>
    </FormDialog>
  );
}
