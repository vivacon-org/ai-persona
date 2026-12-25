import classes from "@/features/earn/styles/classes";
import { useOffers } from "@/features/earn/api/use-offers";
import type { OffersView } from "@/features/earn/types";
import { thisMonth, totals } from "@/features/earn/utils/earnings";
import { PageHeader, Panel, StatusMessage } from "@/shared/components";
import { I18N_KEYS, tr, type TranslationKey } from "@/shared/i18n";
import type { TabProps } from "@/shared/types";
import { compact } from "@/shared/utils";
import type { JSX } from "react";
import { LinkPagePanel } from "./link-page-panel";
import { OffersPanel } from "./offers-panel";

/** The way from a follower to money: page views, clicks on offers, and what came in. */
function Numbers({ data }: { data: OffersView }): JSX.Element {
  const views: number = data.days.reduce((sum, day) => sum + day.views, 0);
  const clicks: number = data.days.reduce((sum, day) => sum + day.clicks, 0);
  const month: string = thisMonth();
  const earned: string[] = totals(data.earnings.filter((earning) => earning.month === month));
  const lastDays: string = tr(I18N_KEYS.LAST_VALUE1_DAYS, { value1: data.statsDays });
  return (
    <ul className={classes.earnNumbers}>
      <li>
        <span>{tr(I18N_KEYS.LINK_PAGE_VIEWS)}</span>
        <b>{compact(views)}</b>
        <small>{lastDays}</small>
      </li>
      <li>
        <span>{tr(I18N_KEYS.CLICKS_ON_OFFERS)}</span>
        <b>{compact(clicks)}</b>
        <small>{lastDays}</small>
      </li>
      <li>
        <span>{tr(I18N_KEYS.EARNED_THIS_MONTH)}</span>
        <b>{earned[0] ?? "–"}</b>
        {earned.length > 1 && <small>{"+ " + earned.slice(1).join(" + ")}</small>}
      </li>
    </ul>
  );
}

const STEPS: readonly TranslationKey[] = [
  I18N_KEYS.EARN_STEP_LINK,
  I18N_KEYS.EARN_STEP_SAVE,
  I18N_KEYS.EARN_STEP_POST,
  I18N_KEYS.EARN_STEP_PAID,
  I18N_KEYS.EARN_STEP_TRACK,
];

/** Shown until the first money is noted: what the user does, and who pays them. */
function HowItEarns(): JSX.Element {
  return (
    <Panel title={tr(I18N_KEYS.EARN_HOW)}>
      <ol className={classes.earnSteps}>
        {STEPS.map((step) => (
          <li key={step}>{tr(step)}</li>
        ))}
      </ol>
    </Panel>
  );
}

/** What the persona recommends, the public page that lists it, and what it brings in. */
export function EarnTab({ active, notify }: TabProps): JSX.Element {
  const { data, refetch }: ReturnType<typeof useOffers> = useOffers(active, notify);
  const reload = (): void => void refetch();
  return (
    <section>
      <PageHeader title={tr(I18N_KEYS.EARN)} description={tr(I18N_KEYS.EARN_DESCRIPTION)} />
      {!data ? (
        <StatusMessage tone="loading" />
      ) : (
        <>
          {!data.earnings.length && <HowItEarns />}
          <Numbers data={data} />
          <OffersPanel offers={data.offers} earnings={data.earnings} onChanged={reload} />
          <LinkPagePanel page={data.page} notify={notify} onSaved={reload} />
        </>
      )}
    </section>
  );
}
