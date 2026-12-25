import classes from "@/features/autopilot/styles/classes";
import type { AutopilotRun, AutopilotView } from "@/features/autopilot/types";
import { withZone } from "@/features/autopilot/utils/browser-zone";
import { runStages } from "@/features/autopilot/utils/run-stages";
import { STEP_LABELS } from "@/features/autopilot/utils/step-labels";
import { api } from "@/shared/api";
import { Button, FeatureNotice, Icon, NativeSelect, Panel, Spinner } from "@/shared/components";
import { useBusy } from "@/shared/hooks";
import { I18N_KEYS, tr, translateExternalText } from "@/shared/i18n";
import type { FeatureId, State, TabProps } from "@/shared/types";
import { featureReady } from "@/shared/utils";
import { useState, type JSX } from "react";
import { OwnMedia } from "./own-media";

/** Without an image or video AI the user adds their own picture or clip on the way. */
const NEEDED: readonly FeatureId[] = ["trends", "text-ai"];

/** Stopped by an error: it goes on by itself within an hour, or when the user presses Retry. */
const waits = (run: AutopilotRun): boolean => run.error !== null && !run.working;

/** Where the post is on its way from the trends to the user. */
function Progress({ run, watermarkTool }: { run: AutopilotRun; watermarkTool: boolean }): JSX.Element {
  return (
    <ol className={classes.stages} aria-label={tr(I18N_KEYS.MAKE_POST_NOW)}>
      {runStages(run, watermarkTool).map(({ label, state }) => (
        <li key={label} className={classes[state]} aria-current={state === "now" ? "step" : undefined}>
          {state === "done" && <Icon name="check" size={14} />}
          {state === "now" && run.status === "preparing" && !waits(run) && <Spinner />}
          {tr(label)}
        </li>
      ))}
    </ol>
  );
}

/** One click: Autopilot makes a post right away, and the user only looks at the result. Works while Autopilot is off. */
export function MakePostNow({
  run,
  status,
  go,
  notify,
  onChanged,
}: {
  /** The newest post made this way that is not decided on. */
  run: AutopilotRun | null;
  onChanged: () => Promise<void>;
} & Pick<TabProps, "status" | "go" | "notify">): JSX.Element {
  const [media, setMedia]: State<AutopilotRun["media"]> = useState<AutopilotRun["media"]>("photo");
  const [busy, act] = useBusy();
  const making: boolean = run?.status === "preparing";
  const watermarkTool: boolean = status?.features?.watermarkCustomAvailable === true;
  const ready: boolean = NEEDED.every((feature) => featureReady(status, feature));
  const send = (path: string, json: { media?: AutopilotRun["media"] }): void => {
    void act(
      path,
      async () => {
        await api<AutopilotView>(path, { json });
        await onChanged();
      },
      (message) => notify(message, "error"),
    );
  };
  const start = (): void => send(withZone("/api/autopilot/now"), { media });
  return (
    <Panel title={tr(I18N_KEYS.MAKE_POST_NOW)}>
      <p className={classes.muted}>
        {tr(I18N_KEYS.MAKE_POST_NOW_EXPLAINED)}
        {watermarkTool && " " + tr(I18N_KEYS.MAKE_POST_NOW_WATERMARK)}
      </p>
      {NEEDED.map((feature) => (
        <FeatureNotice key={feature} status={status} feature={feature} go={go} />
      ))}
      <div className={classes.row}>
        <Button variant="primary" disabled={!ready || making || busy !== null} onClick={start}>
          <Icon name="candidates" />
          {tr(making ? I18N_KEYS.BEING_MADE : run ? I18N_KEYS.MAKE_ANOTHER_POST_NOW : I18N_KEYS.MAKE_POST_NOW)}
        </Button>
        <NativeSelect
          aria-label={tr(I18N_KEYS.PHOTO_OR_VIDEO)}
          value={media}
          disabled={making}
          options={[
            { value: "photo", label: tr(I18N_KEYS.PHOTO) },
            { value: "video", label: tr(I18N_KEYS.MAKE_VIDEOS) },
          ]}
          onChange={setMedia}
        />
      </div>
      {run && (
        <div className={classes.runProgress}>
          <Progress run={run} watermarkTool={watermarkTool} />
          {making && !waits(run) && (
            <p className={classes.muted} role="status">
              {run.slides.length > 1 && run.step !== "post" && (
                <>{tr(I18N_KEYS.SLIDE_OF, { value1: run.slide + 1, value2: run.slides.length })} · </>
              )}
              {tr(STEP_LABELS[run.step])}
            </p>
          )}
          {waits(run) && (
            <p className={run.status === "failed" ? classes.errorText : classes.warnText} role="status">
              {translateExternalText(run.error ?? "")}
            </p>
          )}
          {waits(run) && <OwnMedia run={run} notify={notify} onChanged={onChanged} />}
          {making && waits(run) && (
            <div className={classes.row}>
              <Button disabled={busy !== null} onClick={() => send("/api/autopilot/run", {})}>
                {tr(I18N_KEYS.RETRY)}
              </Button>
              <Button
                variant="danger-quiet"
                disabled={busy !== null}
                onClick={() => send(`/api/autopilot/runs/${run.id}/reject`, {})}
              >
                {tr(I18N_KEYS.STOP)}
              </Button>
            </div>
          )}
          {run.status === "review" && (
            <Button
              variant="link"
              onClick={() => document.getElementById("run-" + run.id)?.scrollIntoView({ block: "center" })}
            >
              {tr(I18N_KEYS.POST_READY_LOOK)}
            </Button>
          )}
        </div>
      )}
    </Panel>
  );
}
