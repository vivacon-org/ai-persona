import classes from "@/features/autopilot/styles/classes";
import type { AutopilotMedia, AutopilotSettings, AutopilotView } from "@/features/autopilot/types";
import { browserZone } from "@/features/autopilot/utils/browser-zone";
import { usePersonaLibrary, type StylePreset } from "@/features/persona";
import { bestHoursOf, type MetricsRow, type Publication } from "@/features/publishing";
import { api } from "@/shared/api";
import { Button, NativeSelect, Panel, StatusMessage } from "@/shared/components";
import { useBusy } from "@/shared/hooks";
import { I18N_KEYS, tr, translateExternalText } from "@/shared/i18n";
import { joinClasses } from "@/shared/styles/join-classes";
import type { Network, Notify, State, Status } from "@/shared/types";
import { featureOf } from "@/shared/utils";
import { useState, type FormEvent, type JSX } from "react";

const MAX_TIMES: number = 3;
/** Added one after another: evening first, then noon and morning. */
const TIMES: readonly string[] = ["19:00", "12:00", "08:00"];

/** What Autopilot makes, when, and whether the user sees it first. */
export function SettingsPanel({
  settings,
  status,
  notify,
  onSaved,
}: {
  settings: AutopilotSettings;
  status: Status | null;
  notify: Notify;
  onSaved: () => void;
}): JSX.Element {
  const [input, setInput]: State<AutopilotSettings> = useState(settings);
  const [error, setError]: State<string | null> = useState<string | null>(null);
  const [busy, run] = useBusy();
  const presets: StylePreset[] = usePersonaLibrary(true, notify).data?.presets ?? [];
  const networks: Network[] = featureOf(status, "publish")?.networks.filter((network) => network.connected) ?? [];
  const timeZone: string = browserZone();
  const patch = (changes: Partial<AutopilotSettings>): void => setInput({ ...input, ...changes });
  const setTime = (index: number, time: string): void =>
    patch({ times: input.times.map((one, position) => (position === index ? time : one)) });
  /** None chosen means every network, so all of them are ticked. */
  const chosen = (id: string): boolean => !input.platforms.length || input.platforms.includes(id);
  const toggleNetwork = (id: string, on: boolean): void => {
    const next: string[] = networks
      .map((network) => network.id)
      .filter((networkId) => (networkId === id ? on : chosen(networkId)));
    if (next.length) patch({ platforms: next.length === networks.length ? [] : next });
  };

  /** The hours whose posts reached the most people, as many as there are times now. */
  function takeBestHours(): void {
    void run(
      "hours",
      async () => {
        const { publications, insights } = await api<{ publications: Publication[]; insights: MetricsRow[] }>(
          "/api/posts/view",
        );
        const hours: number[] = bestHoursOf(publications, insights).slice(0, input.times.length);
        if (!hours.length) return notify(tr(I18N_KEYS.BEST_HOURS_UNKNOWN), "error");
        patch({ times: hours.map((hour) => String(hour).padStart(2, "0") + ":00").sort() });
      },
      setError,
    );
  }

  function save(event: FormEvent): void {
    event.preventDefault();
    setError(null);
    void run(
      "save",
      async () => {
        const view: AutopilotView = await api<AutopilotView>("/api/autopilot/settings", {
          method: "PUT",
          json: { ...input, timeZone },
        });
        setInput(view.settings);
        notify(tr(I18N_KEYS.SAVED));
        onSaved();
      },
      setError,
    );
  }

  return (
    <Panel title={tr(I18N_KEYS.AUTOPILOT_SETTINGS)}>
      <form className={classes.autopilotForm} noValidate onSubmit={save}>
        <fieldset>
          <legend>{tr(I18N_KEYS.POST_EVERY_DAY_AT)}</legend>
          <div className={classes.row}>
            {input.times.map((time, index) => (
              <span key={index} className={classes.time}>
                <input
                  type="time"
                  value={time}
                  aria-label={tr(I18N_KEYS.TIME_VALUE1, { value1: index + 1 })}
                  onChange={(event) => setTime(index, event.target.value)}
                />
                {input.times.length > 1 && (
                  <Button
                    aria-label={tr(I18N_KEYS.REMOVE_TIME_VALUE1, { value1: index + 1 })}
                    onClick={() => patch({ times: input.times.filter((_, position) => position !== index) })}
                  >
                    ×
                  </Button>
                )}
              </span>
            ))}
            {input.times.length < MAX_TIMES && (
              <Button
                onClick={() =>
                  patch({ times: [...input.times, TIMES.find((time) => !input.times.includes(time)) ?? "10:00"] })
                }
              >
                {tr(I18N_KEYS.ADD_TIME)}
              </Button>
            )}
            <Button variant="link" disabled={Boolean(busy)} onClick={takeBestHours}>
              {tr(I18N_KEYS.USE_BEST_HOURS)}
            </Button>
          </div>
          <p className={joinClasses(classes.small, classes.muted)}>
            {tr(I18N_KEYS.TIMES_ARE_IN_ZONE, { value1: timeZone.replaceAll("_", " ") })} {tr(I18N_KEYS.FEW_POSTS_PAY)}
          </p>
        </fieldset>
        {networks.length > 0 && (
          <fieldset>
            <legend>{tr(I18N_KEYS.POST_TO)}</legend>
            <div className={classes.row}>
              {networks.map(({ id, name }) => (
                <label key={id} className={classes.check}>
                  <input
                    type="checkbox"
                    checked={chosen(id)}
                    onChange={(event) => toggleNetwork(id, event.target.checked)}
                  />
                  {name}
                </label>
              ))}
            </div>
          </fieldset>
        )}
        <label className={classes.check}>
          <input
            type="checkbox"
            checked={input.enabled}
            onChange={(event) => patch({ enabled: event.target.checked })}
          />
          {tr(I18N_KEYS.AUTOPILOT_ON)}
        </label>
        <p className={joinClasses(classes.small, classes.muted)}>{tr(I18N_KEYS.AUTOPILOT_EXPLAINED)}</p>
        {input.enabled && (
          <>
            <label>
              {tr(I18N_KEYS.BEFORE_POSTING)}
              <NativeSelect<AutopilotSettings["approval"]>
                value={input.approval}
                onChange={(approval) => patch({ approval })}
                options={[
                  { value: "ask", label: tr(I18N_KEYS.APPROVAL_ASK) },
                  { value: "auto", label: tr(I18N_KEYS.APPROVAL_AUTO) },
                ]}
              />
            </label>
            {input.approval === "auto" && (
              <p className={joinClasses(classes.small, classes.warnText)}>{tr(I18N_KEYS.APPROVAL_AUTO_RISK)}</p>
            )}
            <label>
              {tr(I18N_KEYS.WHAT_TO_MAKE)}
              <NativeSelect<AutopilotMedia>
                value={input.media}
                onChange={(media) => patch({ media })}
                options={[
                  { value: "photos", label: tr(I18N_KEYS.MAKE_PHOTOS) },
                  { value: "videos", label: tr(I18N_KEYS.MAKE_VIDEOS) },
                  { value: "both", label: tr(I18N_KEYS.MAKE_BOTH) },
                ]}
              />
            </label>
            {presets.length > 0 && (
              <label>
                {tr(I18N_KEYS.STYLE_OF_POSTS)}
                <NativeSelect
                  value={input.presetId ?? ""}
                  onChange={(presetId) => patch({ presetId: presetId || null })}
                  options={[
                    { value: "", label: tr(I18N_KEYS.STYLE_FROM_TREND) },
                    ...presets.map((preset) => ({ value: preset.id, label: preset.name })),
                  ]}
                />
              </label>
            )}
            <label>
              {tr(I18N_KEYS.WISHES_FOR_POSTS)}
              <textarea
                rows={3}
                maxLength={500}
                placeholder={tr(I18N_KEYS.WISHES_EXAMPLE)}
                value={input.note}
                onChange={(event) => patch({ note: event.target.value })}
              />
            </label>
            <label>
              {tr(I18N_KEYS.PROMOTE_YOUR_OFFERS)}
              <NativeSelect<number>
                value={input.offerEvery}
                onChange={(offerEvery) => patch({ offerEvery })}
                options={[
                  { value: 0, label: tr(I18N_KEYS.PROMOTE_NEVER) },
                  ...[10, 5, 3].map((count) => ({
                    value: count,
                    label: tr(I18N_KEYS.PROMOTE_EVERY_VALUE1, { value1: count }),
                  })),
                ]}
              />
            </label>
          </>
        )}
        {error && <StatusMessage tone="error">{translateExternalText(error)}</StatusMessage>}
        <div className={classes.row}>
          <Button type="submit" variant="primary" disabled={Boolean(busy)}>
            {busy ? tr(I18N_KEYS.WORKING) : tr(I18N_KEYS.SAVE)}
          </Button>
        </div>
      </form>
    </Panel>
  );
}
