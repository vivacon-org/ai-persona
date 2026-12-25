import classes from "@/features/today/styles/classes";
import { joinClasses } from "@/shared/styles/join-classes";
import type { RankedPost } from "@/features/trends";
import { I18N_KEYS, locale, tr } from "@/shared/i18n";
import type { MetricsRow, Publication } from "@/features/publishing";
import { Badge, Button, Card, Icon, MediaThumbnail, PageHeader, StatusMessage, Surface } from "@/shared/components";
import { postPreviews, ago, compact, featureProblem, HOT } from "@/shared/utils";
import { PublicationStatus } from "@/shared/enums";
import { useToday } from "@/features/today/api/use-today";
import type { Feature, Tab, TabProps } from "@/shared/types";
import type { JSX } from "react";
import { LimitsCard } from "./limits-card";
import { SetupCard } from "./setup-card";

type Todo = { count: number; text: string; tab: Tab; urgent?: boolean };

/** One number about the persona's posts; opens Posts. */
function Stat({
  label,
  value,
  note,
  onOpen,
}: {
  label: string;
  value: string;
  note: string | null;
  onOpen: () => void;
}) {
  return (
    <button type="button" className={classes.stat} onClick={onOpen}>
      <span>{label}</span>
      <b>{value}</b>
      {note && <small>{note}</small>}
    </button>
  );
}

/** Home screen: the persona's numbers, what needs you next, what is left to connect, and hot trends. */
export function TodayTab({ go, status, counts, active, notify }: TabProps): JSX.Element {
  const { data }: ReturnType<typeof useToday> = useToday(active, notify);
  const hot: RankedPost[] | null = data?.trends.filter((post) => post.boost >= HOT).slice(0, 5) ?? null;
  const publications: Publication[] = data?.publications ?? [];
  const metrics: MetricsRow[] = data?.insights ?? [];

  const todo: Todo[] = counts
    ? [
        { count: counts.failed, text: tr(I18N_KEYS.FAILED_POSTS_TO_RETRY), tab: "publish", urgent: true },
        { count: counts.toApprove, text: tr(I18N_KEYS.POSTS_TO_APPROVE), tab: "autopilot" },
        { count: counts.inbox, text: tr(I18N_KEYS.COMMENTS_TO_ANSWER), tab: "inbox" },
        { count: counts.toReview, text: tr(I18N_KEYS.IMAGES_TO_REVIEW), tab: "candidates" },
        { count: counts.ready, text: tr(I18N_KEYS.GOOD_IMAGES_NOT_POST), tab: "candidates" },
        { count: counts.needPrompt, text: tr(I18N_KEYS.IDEAS_NEED_PROMPT), tab: "candidates" },
        { count: counts.needImages, text: tr(I18N_KEYS.PROMPTS_WAITING_FOR_IMAGES), tab: "candidates" },
      ]
    : [];
  const open: Todo[] = todo.filter(({ count }) => count > 0);
  const week: number = Date.now() - 7 * 86_400_000;
  const postedThisWeek: number = publications.filter(
    (publication) => publication.status === PublicationStatus.PUBLISHED && (publication.publishedAt ?? 0) >= week,
  ).length;
  const next: Publication | undefined = publications
    .filter((publication) => publication.status === PublicationStatus.SCHEDULED && publication.scheduledAt)
    .sort((first, second) => first.scheduledAt! - second.scheduledAt! || first.id.localeCompare(second.id))[0];
  const latest: Map<string, MetricsRow> = new Map<string, MetricsRow>();
  for (const row of metrics) if (!row.error) latest.set(row.publicationId, row);
  const reach: number = [...latest.values()].reduce((sum, row) => sum + (row.reach ?? 0), 0);

  const nextAt: Date | null = next?.scheduledAt ? new Date(next.scheduledAt) : null;
  /** While loading "…", then a dash when there is nothing to show. */
  const none: string = data ? "–" : "…";
  const needed: Feature[] = status?.capabilities.filter(({ optional }) => !optional) ?? [];
  const needsSetup: boolean = needed.some((feature) => featureProblem(feature) !== null);

  return (
    <section>
      <PageHeader title={tr(I18N_KEYS.TODAY)} description={tr(I18N_KEYS.WHAT_NEEDS_YOU_NEXT)} />
      <div className={classes.numbers}>
        <Stat
          label={tr(I18N_KEYS.POSTED_THIS_WEEK)}
          value={data ? String(postedThisWeek) : none}
          note={null}
          onOpen={() => go("publish")}
        />
        <Stat
          label={tr(I18N_KEYS.NEXT_PLANNED_POST)}
          value={nextAt?.toLocaleTimeString(locale(), { hour: "2-digit", minute: "2-digit" }) ?? none}
          note={
            nextAt?.toLocaleDateString(locale(), { weekday: "short", day: "numeric", month: "short" }) ??
            (data ? tr(I18N_KEYS.NOTHING_PLANNED) : null)
          }
          onOpen={() => go("publish")}
        />
        <Stat
          label={tr(I18N_KEYS.REACH_OF_RECENT_POSTS)}
          value={latest.size ? compact(reach) : none}
          note={data && !latest.size ? tr(I18N_KEYS.NO_NUMBERS_YET) : null}
          onOpen={() => go("publish")}
        />
      </div>
      <div className={classes.today}>
        <Surface>
          <h2>{tr(I18N_KEYS.NEXT_STEPS)}</h2>
          {!counts ? (
            <StatusMessage tone="loading" />
          ) : open.length === 0 ? (
            <p className={classes.muted}>
              {tr(I18N_KEYS.NOTHING_WAITING_PICK_TREND)}{" "}
              <Button variant="link" onClick={() => go("trends")}>
                {tr(I18N_KEYS.OPEN_TRENDS)}
              </Button>
            </p>
          ) : (
            <ul className={classes.todo}>
              {open.map(({ count, text, tab, urgent }) => (
                <li key={text}>
                  <Button variant="link" className={urgent ? classes.urgent : ""} onClick={() => go(tab)}>
                    <Icon name={tab} />
                    <span>{text}</span>
                    <b>{count}</b>
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </Surface>
        {!status ? (
          <Surface>
            <StatusMessage tone="loading" />
          </Surface>
        ) : needsSetup ? (
          <SetupCard features={needed} go={go} />
        ) : (
          <LimitsCard status={status} go={go} />
        )}
      </div>
      <div className={classes.sectionHead}>
        <h2>{tr(I18N_KEYS.HOT_TRENDS)}</h2>
        <span className={joinClasses(classes.small, classes.muted)}>
          {tr(I18N_KEYS.LEAST_FASTER_THAN_USUAL, { value1: HOT })}
        </span>
        <span className={classes.grow} />
        <Button variant="link" onClick={() => go("trends")}>
          {tr(I18N_KEYS.SEE_ALL_TRENDS)}
        </Button>
      </div>
      {!hot ? (
        <StatusMessage tone="loading" />
      ) : hot.length === 0 ? (
        <StatusMessage>{tr(I18N_KEYS.NONE_RIGHT_NOW)}</StatusMessage>
      ) : (
        <div className={classes.grid}>
          {hot.map((post) => (
            <Card key={post.id} className={classes.hotCard}>
              <div className={classes.media}>
                <MediaThumbnail items={postPreviews(post.media, post.permalink, post.id)} index={0} />
              </div>
              <Badge tone="hot">{post.boost.toFixed(1)}×</Badge>
              <Button
                type="button"
                variant="link"
                className={classes.small}
                onClick={() => go("trends")}
                title={tr(I18N_KEYS.OPEN_TRENDS_PICK)}
              >
                {post.username
                  ? "@" + post.username
                  : post.sourceId.replace(/^hashtag:/, "#").replace(/^account:/, "@")}{" "}
                · {ago(post.postedAt)}
              </Button>
            </Card>
          ))}
        </div>
      )}
    </section>
  );
}
