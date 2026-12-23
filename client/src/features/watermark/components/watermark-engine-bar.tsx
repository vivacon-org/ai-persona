import classes from "@/features/watermark/styles/classes";
import { joinClasses } from "@/shared/styles/join-classes";
import { Surface, Button, Badge, RefreshBar, RefreshButton } from "@/shared/components";
import { useBusy } from "@/shared/hooks";
import { visibly } from "@/shared/utils";
import { I18N_KEYS, tr, translateExternalText } from "@/shared/i18n";
import type { WatermarkEngineStatus } from "@/features/watermark/types";
import type { JSX } from "react";

type Props = {
  engine: WatermarkEngineStatus | null;
  busy: boolean;
  onRefresh: () => Promise<void>;
  onError: (message: string) => void;
  onOpenSettings: () => void;
};

/** Shows whether the Gemini API key is set for General watermark removal, and how many models it offers. */
export function WatermarkEngineBar({ engine, busy, onRefresh, onError, onOpenSettings }: Props): JSX.Element {
  const [refreshing, run]: ReturnType<typeof useBusy> = useBusy();
  const badgeClass: "failed" | "scheduled" | "published" = !engine
    ? "scheduled"
    : engine.available
      ? "published"
      : "failed";
  const badgeText: string = !engine
    ? tr(I18N_KEYS.CHECKING)
    : engine.available
      ? tr(I18N_KEYS.API_KEY_CONNECTED)
      : tr(I18N_KEYS.API_KEY_REQUIRED);

  return (
    <Surface as="section" className={classes.wmAccount} aria-label={tr(I18N_KEYS.GEMINI)}>
      <div className={classes.row} style={{ gap: 10 }}>
        <h2 style={{ margin: 0 }}>{tr(I18N_KEYS.GEMINI)} API</h2>
        <Badge tone={badgeClass} status>
          {badgeText}
        </Badge>
        {engine?.available && (
          <span className={joinClasses(classes.small, classes.muted)}>
            {tr(engine.models.length === 1 ? I18N_KEYS.VALUE1_MODEL : I18N_KEYS.VALUE1_MODELS, {
              value1: engine.models.length,
            })}
          </span>
        )}
        <span className={classes.grow} />
        <RefreshButton
          refreshing={Boolean(refreshing)}
          disabled={busy}
          title={tr(I18N_KEYS.REFRESH_MODELS)}
          onClick={() => void run("refresh", () => visibly(onRefresh), onError)}
        />
        <Button type="button" onClick={onOpenSettings}>
          {tr(I18N_KEYS.API_KEYS)}
        </Button>
      </div>
      <RefreshBar refreshing={Boolean(refreshing)} />
      {engine?.blocked && (
        <p className={joinClasses(classes.small, classes.warnText)} style={{ margin: "6px 0 0" }}>
          {translateExternalText(engine.blocked)}
        </p>
      )}
    </Surface>
  );
}
