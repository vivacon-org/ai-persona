import type { JSX } from "react";
import classes from "@/features/settings/styles/classes";
import { joinClasses } from "@/shared/styles/join-classes";
import { I18N_KEYS, tr } from "@/shared/i18n";
import type { Feature, FeatureProvider, TabProps } from "@/shared/types";
import { api } from "@/shared/api";
import { useBusy } from "@/shared/hooks";
import { FEATURE_NAMES, featureProblem, shortName } from "@/shared/utils";
import { Badge, Icon, NativeSelect, Panel, StatusMessage } from "@/shared/components";

const AUTOMATIC: string = "";

function labelOf({ name, connected }: FeatureProvider): string {
  return connected ? shortName(name) : tr(I18N_KEYS.NAME_NOT_CONNECTED, { value1: shortName(name) });
}

/** One part of the app: a single choice of provider, or a button to switch each one on or off. */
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
    <li>
      <div>
        <div className={classes.row}>
          <b>{name}</b>
          {problem && (
            <Badge tone="failed" status>
              {tr(I18N_KEYS.FEATURE_NOT_READY)}
            </Badge>
          )}
        </div>
        {problem && <p className={joinClasses(classes.small, classes.muted)}>{problem}</p>}
      </div>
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
                !chosen && used[0]
                  ? tr(I18N_KEYS.AUTOMATIC_NOW, { value1: shortName(used[0].name) })
                  : tr(I18N_KEYS.AUTOMATIC),
            },
            ...providers.map((provider) => ({ value: provider.id, label: labelOf(provider) })),
          ]}
        />
      ) : (
        <div className={classes.serviceChips} role="group" aria-label={name}>
          {providers.map((provider) => {
            const last: boolean = provider.used && used.length === 1;
            return (
              <label
                key={provider.id}
                className={joinClasses(classes.serviceChip, !provider.connected && classes.unlinked)}
                title={last ? tr(I18N_KEYS.LEAST_ONE_SERVICE_MUST) : undefined}
              >
                <input
                  type="checkbox"
                  checked={provider.used}
                  disabled={busy || last}
                  onChange={(event) => toggle(provider.id, event.target.checked)}
                />
                <Icon name="check" size={14} />
                {labelOf(provider)}
              </label>
            );
          })}
        </div>
      )}
    </li>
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
    <Panel title={tr(I18N_KEYS.PROVIDERS)}>
      <p className={joinClasses(classes.muted, classes.small)}>{tr(I18N_KEYS.CHOOSE_WHICH_CONNECTED_SERVICE)}</p>
      {status ? (
        <ul className={classes.featureList}>
          {status.capabilities.map((feature) => (
            <FeatureRow
              key={feature.id}
              feature={feature}
              busy={!!busy}
              onChoose={(providers) => choose(feature.id, providers)}
            />
          ))}
        </ul>
      ) : (
        <StatusMessage tone="loading" />
      )}
    </Panel>
  );
}
