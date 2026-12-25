import classes from "@/features/earn/styles/classes";
import type { Earning, Offer, OfferKind } from "@/features/earn/types";
import { totals } from "@/features/earn/utils/earnings";
import { api } from "@/shared/api";
import { ActionMenu, Badge, Button, FormDialog, Panel, StatusMessage } from "@/shared/components";
import { useBusy } from "@/shared/hooks";
import { I18N_KEYS, tr, type TranslationKey } from "@/shared/i18n";
import { joinClasses } from "@/shared/styles/join-classes";
import type { State } from "@/shared/types";
import { useState, type JSX } from "react";
import { EarningsDialog } from "./earnings-dialog";
import { OfferDialog } from "./offer-dialog";

const KIND_LABELS: Record<OfferKind, TranslationKey> = {
  affiliate: I18N_KEYS.OFFER_AFFILIATE,
  sponsored: I18N_KEYS.OFFER_SPONSORED,
  own: I18N_KEYS.OFFER_OWN,
};

type Open = { dialog: "edit" | "earnings" | "delete"; offer: Offer } | { dialog: "add" };

/** Everything the persona earns with. */
export function OffersPanel({
  offers,
  earnings,
  onChanged,
}: {
  offers: Offer[];
  earnings: Earning[];
  onChanged: () => void;
}): JSX.Element {
  const [open, setOpen]: State<Open | null> = useState<Open | null>(null);
  const [error, setError]: State<string | null> = useState<string | null>(null);
  const [busy, run] = useBusy();
  const close = (): void => {
    setError(null);
    setOpen(null);
  };
  const saved = (): void => {
    close();
    onChanged();
  };

  return (
    <Panel
      title={tr(I18N_KEYS.OFFERS)}
      extra={
        <Button variant="primary" onClick={() => setOpen({ dialog: "add" })}>
          {tr(I18N_KEYS.ADD_OFFER)}
        </Button>
      }
    >
      {offers.length === 0 ? (
        <StatusMessage>{tr(I18N_KEYS.NO_OFFERS_YET)}</StatusMessage>
      ) : (
        <ul className={classes.offerList}>
          {offers.map((offer) => (
            <li key={offer.id}>
              <div className={classes.grow}>
                <h3>
                  {offer.title}
                  <Badge>{tr(KIND_LABELS[offer.kind])}</Badge>
                  {!offer.shown && <Badge>{tr(I18N_KEYS.OFFER_NOT_ON_PAGE)}</Badge>}
                </h3>
                <p className={joinClasses(classes.small, classes.muted)}>
                  {[
                    new URL(offer.url).hostname.replace(/^www\./, ""),
                    tr(I18N_KEYS.OFFER_CLICKS_VALUE1, { value1: offer.clicks }),
                    tr(I18N_KEYS.OFFER_POSTS_VALUE1, { value1: offer.posts }),
                    ...totals(earnings.filter((earning) => earning.offerId === offer.id)),
                  ].join(" · ")}
                </p>
              </div>
              <Button onClick={() => setOpen({ dialog: "earnings", offer })}>{tr(I18N_KEYS.ADD_EARNINGS)}</Button>
              <ActionMenu
                label={tr(I18N_KEYS.MORE_FOR_VALUE1, { value1: offer.title })}
                actions={[
                  { label: tr(I18N_KEYS.EDIT), onSelect: () => setOpen({ dialog: "edit", offer }) },
                  { label: tr(I18N_KEYS.DELETE), danger: true, onSelect: () => setOpen({ dialog: "delete", offer }) },
                ]}
              />
            </li>
          ))}
        </ul>
      )}
      {open?.dialog === "add" && <OfferDialog offer={null} onClose={close} onSaved={saved} />}
      {open?.dialog === "edit" && <OfferDialog offer={open.offer} onClose={close} onSaved={saved} />}
      {open?.dialog === "earnings" && (
        <EarningsDialog offer={open.offer} earnings={earnings} onClose={close} onSaved={saved} />
      )}
      {open?.dialog === "delete" && (
        <FormDialog
          title={tr(I18N_KEYS.DELETE_PERSONA_TITLE, { value1: open.offer.title })}
          action={tr(I18N_KEYS.DELETE)}
          danger
          error={error}
          busy={Boolean(busy)}
          onClose={close}
          onSubmit={() =>
            void run(
              "delete",
              async () => {
                await api(`/api/offers/${open.offer.id}`, { method: "DELETE" });
                saved();
              },
              setError,
            )
          }
        >
          <p>{tr(I18N_KEYS.DELETE_OFFER_LOSES)}</p>
        </FormDialog>
      )}
    </Panel>
  );
}
