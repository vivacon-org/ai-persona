import type { JSX } from "react";
import { I18N_KEYS, tr } from "@/shared/i18n";
import type { Feature, FeatureId, TabProps } from "@/shared/types";
import { FEATURE_NAMES, featureOf, featureProblem } from "@/shared/utils/features";
import classes from "@/shared/styles/classes";
import { Button } from "./button";

/** Says which provider to connect when a part of the app has none. Shows nothing while it works. */
export function FeatureNotice({
  status,
  feature: id,
  go,
}: {
  status: TabProps["status"] | undefined;
  feature: FeatureId;
  go?: TabProps["go"] | undefined;
}): JSX.Element | null {
  const feature: Feature | undefined = featureOf(status, id);
  const problem: string | null = feature ? featureProblem(feature) : null;
  if (!problem) return null;
  return (
    <div className={classes.notice} role="status">
      <span>
        <b>{tr(FEATURE_NAMES[id])}</b> · {problem}
      </span>
      {go && <Button onClick={() => go("setup")}>{tr(I18N_KEYS.OPEN_SETTINGS)}</Button>}
    </div>
  );
}
