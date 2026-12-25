import { useAutopilot } from "@/features/autopilot/api/use-autopilot";
import classes from "@/features/autopilot/styles/classes";
import type { AutopilotRun, AutopilotSettings, AutopilotView, QueuedPost } from "@/features/autopilot/types";
import { withZone } from "@/features/autopilot/utils/browser-zone";
import { calendarItems } from "@/features/autopilot/utils/calendar-items";
import { ensureJpegs } from "@/features/autopilot/utils/ensure-jpeg";
import { slotLabel } from "@/features/autopilot/utils/slot-label";
import { PostModal, type Publication } from "@/features/publishing";
import { api } from "@/shared/api";
import { Button, FeatureNotice, PageHeader, Panel, StatusMessage } from "@/shared/components";
import { useBusy } from "@/shared/hooks";
import { PublicationStatus } from "@/shared/enums";
import { I18N_KEYS, tr, translateExternalText } from "@/shared/i18n";
import type { FeatureId, State, TabProps } from "@/shared/types";
import { errorMessage } from "@/shared/utils";
import { useState, type JSX } from "react";
import { AddMedia } from "./add-media";
import { DraftCard, type DraftAction } from "./draft-card";
import { MakePostNow } from "./make-post-now";
import { PostCalendar } from "./post-calendar";
import { RedoDialog } from "./redo-dialog";
import { RunCard, type RunAction } from "./run-card";
import { SettingsPanel } from "./settings-panel";

/** What "Make a post now" needs is said there. */
function neededFeatures({ enabled, media }: AutopilotSettings): FeatureId[] {
  return ["publish", ...(enabled && media !== "photos" ? (["video-ai"] as const) : [])];
}

/** The plan: which day has which post, what waits for a yes, and the times posts go out. */
export function AutopilotTab({ active, notify, go, status, refresh }: TabProps): JSX.Element {
  const { data, refetch }: ReturnType<typeof useAutopilot> = useAutopilot(active, notify);
  const [redoing, setRedoing]: State<AutopilotRun | null> = useState<AutopilotRun | null>(null);
  const [editing, setEditing]: State<QueuedPost | null> = useState<QueuedPost | null>(null);
  const [busy, act] = useBusy();
  const notifyError = (message: string): void => notify(message, "error");
  const reload = async (): Promise<void> => {
    await refetch();
    refresh(); // the badges
  };
  const send = (run: AutopilotRun, action: "approve" | "redo" | "reject", note = "", slide?: number): void => {
    setRedoing(null);
    void act(
      run.id,
      async () => {
        if (action === "approve") await ensureJpegs(run.results);
        const view: AutopilotView = await api<AutopilotView>(`/api/autopilot/runs/${run.id}/${action}`, {
          json: { note, ...(slide === undefined ? {} : { slide }) },
        });
        await reload();
        const slotAt: number = view.runs.find((one) => one.id === run.id)?.slotAt ?? run.slotAt;
        if (action === "approve")
          notify(tr(I18N_KEYS.GOES_OUT_VALUE1, { value1: slotLabel(slotAt, view.settings.timeZone) }));
      },
      notifyError,
    );
  };
  const handle = (run: AutopilotRun, action: RunAction): void => {
    if (action === "reject") {
      if (confirm(tr(I18N_KEYS.REJECT_POST_ASK))) send(run, action);
    } else if (action === "approve") send(run, action);
    else if (action === "redo") setRedoing(run);
    else if (run.publication) setEditing({ publication: run.publication, results: run.results });
  };
  /** Plans the user's own posts one after another, so each sees the days the ones before it got. */
  const approve = (posts: readonly QueuedPost[]): void => {
    void act(
      "approve",
      async () => {
        const times: number[] = [];
        for (const { publication, results } of posts)
          try {
            await ensureJpegs(results);
            const planned: Publication = await api<Publication>(
              withZone(`/api/autopilot/posts/${publication.id}/approve`),
              { method: "POST" },
            );
            if (planned.scheduledAt) times.push(planned.scheduledAt);
          } catch (error) {
            notifyError(translateExternalText(errorMessage(error)));
          }
        await reload();
        const [first] = times;
        if (times.length > 1) notify(tr(I18N_KEYS.POSTS_PLANNED_VALUE1, { value1: times.length }));
        else if (first && data)
          notify(tr(I18N_KEYS.GOES_OUT_VALUE1, { value1: slotLabel(first, data.settings.timeZone) }));
      },
      notifyError,
    );
  };
  const handleDraft = (post: QueuedPost, action: DraftAction): void => {
    if (action === "approve") approve([post]);
    else if (action === "edit") setEditing(post);
    else if (confirm(tr(I18N_KEYS.DISCARD_POST_RETURN_IMAGES)))
      void act(
        post.publication.id,
        async () => {
          await api(`/api/publications/${post.publication.id}`, { method: "DELETE" });
          await reload();
        },
        notifyError,
      );
  };

  if (!data)
    return (
      <section>
        <PageHeader title={tr(I18N_KEYS.CALENDAR)} description={tr(I18N_KEYS.CALENDAR_DESCRIPTION)} />
        <StatusMessage tone="loading" />
      </section>
    );

  const settings: AutopilotSettings = data.settings;
  const drafts: QueuedPost[] = data.posts.filter(({ publication }) => publication.status === PublicationStatus.DRAFT);
  const ready: QueuedPost[] = drafts.filter(({ publication }) => publication.platforms.length > 0);
  const review: AutopilotRun[] = data.runs.filter((run) => run.status === "review");
  const failed: AutopilotRun[] = data.runs.filter((run) => run.status === "failed");
  /** The newest post the user asked for with a click, until they decide on it. */
  const [asked]: AutopilotRun[] = data.runs
    .filter((run) => run.manual && run.status !== "approved")
    .sort((a, b) => b.createdAt - a.createdAt || a.id.localeCompare(b.id));
  const making: AutopilotRun[] = data.runs.filter((run) => run.status === "preparing" && run.id !== asked?.id);
  const cards = (runs: AutopilotRun[]): JSX.Element[] =>
    runs.map((run) => (
      <RunCard
        key={run.id}
        run={run}
        timeZone={settings.timeZone}
        status={status}
        busy={busy !== null}
        onAction={(action) => handle(run, action)}
      />
    ));
  return (
    <section>
      <PageHeader title={tr(I18N_KEYS.CALENDAR)} description={tr(I18N_KEYS.CALENDAR_DESCRIPTION)} />
      {neededFeatures(settings).map((feature) => (
        <FeatureNotice key={feature} status={status} feature={feature} go={go} />
      ))}
      {status && !status.autoPublish && (
        <div className={classes.notice} role="status">
          <span>{tr(I18N_KEYS.AUTOPILOT_NEEDS_PUBLISHING)}</span>
          <Button onClick={() => go("setup")}>{tr(I18N_KEYS.OPEN_SETTINGS)}</Button>
        </div>
      )}
      <MakePostNow run={asked ?? null} status={status} go={go} notify={notify} onChanged={reload} />
      <PostCalendar
        items={calendarItems(data)}
        timeZone={settings.timeZone}
        onOpen={({ publication, results }) => publication && setEditing({ publication, results })}
      />
      <Panel
        title={tr(I18N_KEYS.WAITING_FOR_YOUR_YES)}
        extra={
          ready.length > 1 && (
            <Button variant="primary" disabled={busy !== null} onClick={() => approve(ready)}>
              {tr(I18N_KEYS.APPROVE_ALL_VALUE1, { value1: ready.length })}
            </Button>
          )
        }
      >
        <AddMedia notify={notify} onAdded={reload} />
        {drafts.length + review.length === 0 ? (
          <p className={classes.muted}>{tr(I18N_KEYS.NOTHING_WAITS_FOR_YOU)}</p>
        ) : (
          <div className={classes.runs}>
            {cards(review)}
            {drafts.map((post) => (
              <DraftCard
                key={post.publication.id}
                post={post}
                status={status}
                busy={busy !== null}
                onAction={(action) => handleDraft(post, action)}
              />
            ))}
          </div>
        )}
      </Panel>
      {settings.enabled && making.length + review.length + failed.length === 0 && (
        <StatusMessage>{tr(I18N_KEYS.AUTOPILOT_NOTHING_YET)}</StatusMessage>
      )}
      {making.length > 0 && (
        <Panel title={tr(I18N_KEYS.BEING_MADE)}>
          <div className={classes.runs}>{cards(making)}</div>
        </Panel>
      )}
      {failed.length > 0 && (
        <Panel title={tr(I18N_KEYS.DID_NOT_WORK)}>
          <div className={classes.runs}>{cards(failed)}</div>
        </Panel>
      )}
      <SettingsPanel settings={settings} status={status} notify={notify} onSaved={() => void reload()} />
      {redoing && (
        <RedoDialog
          slides={redoing.slides.length}
          onClose={() => setRedoing(null)}
          onRedo={(note, slide) => send(redoing, "redo", note, slide)}
        />
      )}
      {editing && (
        <PostModal
          pub={editing.publication}
          results={editing.results}
          ready={[]}
          status={status}
          go={go}
          notify={notify}
          bestHours={[]}
          onClose={() => {
            setEditing(null);
            void reload();
          }}
        />
      )}
    </section>
  );
}
