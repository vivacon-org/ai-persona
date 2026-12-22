import type { JSX } from "react";
import classes from "@/features/settings/styles/classes";
import { joinClasses } from "@/shared/styles/join-classes";
import { I18N_KEYS, tr } from "@/shared/i18n";
import type { Feature, FeatureProvider, TabProps } from "@/shared/types";
import { api } from "@/shared/api";
import { useBusy } from "@/shared/hooks";
import { FEATURE_NAMES, featureProblem } from "@/shared/utils";
import { Badge, NativeSelect, Panel, StatusMessage } from "@/shared/components";

const AUTOMATIC: string = "";

function labelOf({ name, connected }: FeatureProvider): string {
  return connected ? name : tr(I18N_KEYS.NAME_NOT_CONNECTED, { value1: name });
}

/** One part of the app: a single choice of provider, or a tick for each one that takes part. */
function FeatureRow({
  feature,
  busy,
  onChoose,
}: {
  feature: Feature;
  busy: boolean;
  /** null: let the app decide. */
  onChoose: (providers: string[] | null) => void;
}) {
  const { mode, chosen, providers } = feature;
  const name: string = tr(FEATURE_NAMES[feature.id]);
  const used: FeatureProvider[] = providers.filter((provider) => provider.used);
  const problem: string | null = featureProblem(feature);
  const toggle: (id: string, on: boolean) => void = (id, on) => {
    const next: string[] = providers
      .filter((provider) => (provider.id === id ? on : provider.used))
      .map((provider) => provider.id);
    onChoose(next.length === providers.length ? null : next);
  };
  return (
    <div className={classes.col} style={{ gap: 6 }}>
      <div className={classes.row}>
        <b>{name}</b>
        <Badge tone={problem ? "failed" : "published"} status>
          {tr(problem ? I18N_KEYS.FEATURE_NOT_READY : I18N_KEYS.FEATURE_READY)}
        </Badge>
        <span className={classes.grow} />
        {mode === "one" ? (
          <NativeSelect
            aria-label={name}
            disabled={busy}
            value={chosen ? (used[0]?.id ?? AUTOMATIC) : AUTOMATIC}
            onChange={(id) => onChoose(id === AUTOMATIC ? null : [id])}
            options={[
              {
                value: AUTOMATIC,
                label:
                  !chosen && used[0] ? tr(I18N_KEYS.AUTOMATIC_NOW, { value1: used[0].name }) : tr(I18N_KEYS.AUTOMATIC),
              },
              ...providers.map((provider) => ({ value: provider.id, label: labelOf(provider) })),
            ]}
          />
        ) : (
          <div className={classes.row} role="group" aria-label={name}>
            {providers.map((provider) => (
              <label key={provider.id} className={classes.check}>
                <input
                  type="checkbox"
                  checked={provider.used}
                  disabled={busy || (provider.used && used.length === 1)}
                  onChange={(event) => toggle(provider.id, event.target.checked)}
                />
                {labelOf(provider)}
              </label>
            ))}
          </div>
        )}
      </div>
      {problem && <span className={joinClasses(classes.small, classes.muted)}>{problem}</span>}
    </div>
  );
}

/** Which provider does each part of the app's work: the customer's choice, or automatic. */
export function FeaturesPanel({
  notify,
  status,
  refresh,
}: Pick<TabProps, "notify" | "status" | "refresh">): JSX.Element {
  const [busy, run]: ReturnType<typeof useBusy> = useBusy();
  const choose: (id: string, providers: string[] | null) => void = (id, providers) =>
    void run(
      id,
      async () => {
        await api(`/api/features/${id}`, { method: "PUT", json: { providers } });
        notify(tr(I18N_KEYS.PROVIDER_CHOICE_SAVED));
        refresh();
      },
      (message) => notify(message, "error"),
    );
  return (
    <Panel id="providers" title={tr(I18N_KEYS.PROVIDERS)}>
      <p className={joinClasses(classes.muted, classes.small)}>{tr(I18N_KEYS.CHOOSE_WHICH_CONNECTED_SERVICE)}</p>
      {status ? (
        <div className={classes.col} style={{ gap: 16, marginTop: 12 }}>
          {status.capabilities.map((feature) => (
            <FeatureRow
              key={feature.id}
              feature={feature}
              busy={!!busy}
              onChoose={(providers) => choose(feature.id, providers)}
            />
          ))}
        </div>
      ) : (
        <StatusMessage tone="loading" />
      )}
    </Panel>
  );
}
