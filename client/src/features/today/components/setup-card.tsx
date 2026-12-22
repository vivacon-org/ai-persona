import classes from "@/features/today/styles/classes";
import { joinClasses } from "@/shared/styles/join-classes";
import type { JSX } from "react";
import { Button, Icon, ProgressBar, Surface } from "@/shared/components";
import { I18N_KEYS, tr } from "@/shared/i18n";
import type { Feature, TabProps } from "@/shared/types";
import { FEATURE_NAMES, featureProblem } from "@/shared/utils";

/** What is not connected yet, as one thing to do instead of a list of errors. */
export function SetupCard({ features, go }: { features: Feature[]; go: TabProps["go"] }): JSX.Element {
  const ready: number = features.filter((feature) => !featureProblem(feature)).length;
  const summary: string = tr(I18N_KEYS.PARTS_APP_READY, { value1: ready, value2: features.length });
  return (
    <Surface>
      <h2>{tr(I18N_KEYS.FINISH_SETTING_UP)}</h2>
      <p className={joinClasses(classes.small, classes.muted)}>{summary}</p>
      <ProgressBar label={summary} value={ready} max={features.length} />
      <ul className={classes.setupList}>
        {features.map((feature) => {
          const problem: string | null = featureProblem(feature);
          return (
            <li key={feature.id} className={problem ? "" : classes.done} title={problem ?? undefined}>
              <i>{!problem && <Icon name="check" size={12} />}</i>
              {tr(FEATURE_NAMES[feature.id])}
            </li>
          );
        })}
      </ul>
      <Button variant="primary" onClick={() => go("setup")}>
        {tr(I18N_KEYS.CONNECT_SERVICES)}
      </Button>
    </Surface>
  );
}
