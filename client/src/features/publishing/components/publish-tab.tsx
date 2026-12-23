import classes from "@/features/publishing/styles/classes";
import { joinClasses } from "@/shared/styles/join-classes";
import { type TranslationKey, I18N_KEYS, locale, tr, translateExternalText } from "@/shared/i18n";
import { usePosts } from "@/features/publishing/api/use-posts";
import type { State, TabProps } from "@/shared/types";
import { PublicationStatus, ResultStatus } from "@/shared/enums";
import { useEffect, useState, type JSX } from "react";
import { api } from "@/shared/api";
import type { FlowResult } from "@/features/studio";
import type { MetricsRow, Publication } from "@/features/publishing/types";
import { networkName, publicationPreviews } from "@/shared/utils";
import {
  InfiniteList,
  LinkButton,
  PageHeader,
  Button,
  FeatureNotice,
  Card,
  FilterGroup,
  MediaPoster,
  Badge,
  type FilterOption,
  StatusMessage,
} from "@/shared/components";
import { useBusy } from "@/shared/hooks";
import { AnalyticsTab } from "@/features/analytics";
import { PostModal } from "./post-modal";
import { bestHoursOf } from "@/features/publishing/utils/insights";
import { NewPostPicker } from "./new-post-picker";
import { Published } from "./published";

type View = Exclude<PublicationStatus, PublicationStatus.PUBLISHING>;
const VIEWS: [View, TranslationKey][] = [
  [PublicationStatus.DRAFT, I18N_KEYS.DRAFTS],
  [PublicationStatus.SCHEDULED, I18N_KEYS.SCHEDULED],
  [PublicationStatus.FAILED, I18N_KEYS.FAILED],
  [PublicationStatus.PUBLISHED, I18N_KEYS.PUBLISHED],
];

/** Posts: every post from draft to published (with insights) in one place. */
export function PublishTab({ notify, status, go, active, refresh }: TabProps): JSX.Element {
  const [view, setView]: State<View | null> = useState<View | null>(() => {
    const hash: string = location.hash.slice(1).split("/")[0] ?? "";
    return hash === "history" || hash === "analytics" || hash === "dashboard" ? PublicationStatus.PUBLISHED : null;
  });
  const [editing, setEditing]: State<Publication | null> = useState<Publication | null>(null);
  const [picking, setPicking]: State<boolean> = useState(false);
  const [busy, run]: readonly [
    string | null,
    (key: string, action: () => Promise<void>, onError: (message: string) => void) => Promise<void>,
  ] = useBusy();

  const { data, refetch }: ReturnType<typeof usePosts> = usePosts(active, notify);
  const results: FlowResult[] = data?.results.filter((result) => result.status === ResultStatus.GOOD) ?? [];
  const publications: Publication[] | null = data?.publications ?? null;
  const metrics: MetricsRow[] = data?.insights ?? [];
  useEffect(() => {
    if (!publications) return;
    const preferred: View[] = [PublicationStatus.FAILED, PublicationStatus.DRAFT, PublicationStatus.SCHEDULED];
    setView(
      (currentView) =>
        currentView ??
        preferred.find((status) => publications.some((post) => post.status === status)) ??
        PublicationStatus.PUBLISHED,
    );
  }, [publications]);
  const reloadAll: () => Promise<void> = async () => {
    await refetch({ throwOnError: true });
    refresh();
  };

  const allPublications: Publication[] = publications ?? [];
  const usedResultIds: Set<string> = new Set(
    allPublications
      .filter((publication) => publication.status === PublicationStatus.PUBLISHED)
      .flatMap((publication) => publication.resultIds),
  );
  const readyResults: FlowResult[] = results.filter((result) => !usedResultIds.has(result.id));
  const fileOf: (resultId: string) => string | undefined = (resultId: string) =>
    results.find((result) => result.id === resultId)?.file;
  const countByView: (targetView: View) => number = (targetView: View) =>
    allPublications.filter(
      (publication) =>
        publication.status === targetView ||
        (targetView === PublicationStatus.SCHEDULED && publication.status === PublicationStatus.PUBLISHING),
    ).length;
  const filteredPublications: Publication[] = allPublications
    .filter(
      (publication) =>
        publication.status === view ||
        (view === PublicationStatus.SCHEDULED && publication.status === PublicationStatus.PUBLISHING),
    )
    .sort((first, second) =>
      view === PublicationStatus.PUBLISHED
        ? (second.publishedAt ?? 0) - (first.publishedAt ?? 0) || first.id.localeCompare(second.id)
        : view === PublicationStatus.SCHEDULED
          ? (first.scheduledAt ?? 0) - (second.scheduledAt ?? 0) || first.id.localeCompare(second.id)
          : second.updatedAt - first.updatedAt || first.id.localeCompare(second.id),
    );
  const latest: (publicationId: string) => MetricsRow | undefined = (publicationId: string) =>
    metrics.filter((metric) => metric.publicationId === publicationId).at(-1);
  const filters: FilterOption<View>[] = VIEWS.map(([value, label]) => {
    const count: number = countByView(value);
    return {
      value,
      label: tr(label),
      count,
      ...(value === PublicationStatus.FAILED && count ? { className: classes.alert } : {}),
    };
  });

  return (
    <section>
      <PageHeader
        title={tr(I18N_KEYS.POSTS)}
        description={
          status?.autoPublish ? tr(I18N_KEYS.AUTO_PUBLISHING_IS_ON) : tr(I18N_KEYS.AUTO_PUBLISHING_TURNS_AFTER)
        }
      >
        <Button variant="primary" title={tr(I18N_KEYS.BUILD_POST_GOOD_IMAGES)} onClick={() => setPicking(true)}>
          {tr(I18N_KEYS.NEW_POST_WITH_PLUS)}
        </Button>
      </PageHeader>
      <FeatureNotice status={status} feature="publish" go={go} />
      <FilterGroup label={tr(I18N_KEYS.POSTS)} options={filters} value={view} onChange={setView} />
      {!publications ? (
        <StatusMessage tone="loading" />
      ) : view === PublicationStatus.PUBLISHED ? (
        <Published
          active={active}
          list={filteredPublications}
          fileOf={fileOf}
          latest={latest}
          nameOf={(id) => networkName(status, id)}
          metrics={metrics}
          busy={busy}
          onCollect={() =>
            run(
              "collect",
              async () => {
                const collected: { read: number } = await api<{ read: number }>("/api/insights/collect", {
                  method: "POST",
                });
                await refetch({ throwOnError: true });
                notify(
                  collected.read
                    ? tr(I18N_KEYS.READ_INSIGHTS_POST_S, { value1: collected.read })
                    : tr(I18N_KEYS.NO_POST_DUE_NEW),
                );
              },
              (message) => notify(message, "error"),
            )
          }
          onDiscard={(publication) => {
            if (!confirm(tr(I18N_KEYS.DISCARD_PUBLISHED_RECORD_RETURN))) return;
            run(
              "del-" + publication.id,
              async () => {
                await api(`/api/publications/${publication.id}`, { method: "DELETE" });
                await reloadAll();
                notify(tr(I18N_KEYS.RETURNED_IMAGES_TO_STUDIO));
              },
              (message) => notify(message, "error"),
            );
          }}
          socialAccounts={
            <AnalyticsTab
              active={active && view === PublicationStatus.PUBLISHED}
              notify={notify}
              status={status}
              go={go}
              embedded
            />
          }
        />
      ) : filteredPublications.length === 0 ? (
        <StatusMessage>
          {view === PublicationStatus.DRAFT ? (
            <>
              {tr(I18N_KEYS.NO_DRAFTS_START_ONE)}{" "}
              <LinkButton onClick={() => go("candidates")}>{tr(I18N_KEYS.STUDIO)}</LinkButton>{" "}
              {tr(I18N_KEYS.STEP_3_NEW_POST)}
            </>
          ) : view === PublicationStatus.SCHEDULED ? (
            tr(I18N_KEYS.NOTHING_SCHEDULED)
          ) : (
            tr(I18N_KEYS.NO_FAILED_POSTS)
          )}
        </StatusMessage>
      ) : (
        <InfiniteList items={filteredPublications} active={active} key={view}>
          {(publication) => {
            const preview: ReturnType<typeof publicationPreviews>[number] | undefined = publicationPreviews(
              publication.resultIds,
              fileOf,
            )[0];
            return (
              <Card key={publication.id} className={classes.tallCard} onClick={() => setEditing(publication)}>
                <div className={classes.media} aria-hidden="true">
                  {preview ? (
                    <MediaPoster item={preview} />
                  ) : (
                    <span className={classes.expired}>{tr(I18N_KEYS.NO_PREVIEW)}</span>
                  )}
                </div>
                <div className={classes.cardBody}>
                  <div className={classes.cardInfo}>
                    <div className={classes.row}>
                      <Badge tone={publication.status}>
                        <span className={classes.statusLabel}>{translateExternalText(publication.status)}</span>
                        {publication.status === PublicationStatus.SCHEDULED && publication.scheduledAt
                          ? ` · ${new Date(publication.scheduledAt).toLocaleString(locale())}`
                          : null}
                      </Badge>
                    </div>
                    <div className={classes.caption} title={publication.caption}>
                      {publication.caption || <span className={classes.muted}>{tr(I18N_KEYS.NO_CAPTION_YET)}</span>}
                    </div>
                    <div className={joinClasses(classes.small, classes.muted)}>
                      {publication.platforms.map((id) => networkName(status, id)).join(" + ")} ·{" "}
                      {publication.resultIds.length} {tr(I18N_KEYS.IMAGE_S)}
                    </div>
                    {publication.status === PublicationStatus.FAILED && (
                      <div className={joinClasses(classes.small, classes.errorText)}>
                        {publication.results
                          .filter((result) => !result.ok)
                          .map((result) => `${networkName(status, result.platform)}: ${result.error}`)
                          .join("; ")}
                      </div>
                    )}
                  </div>
                  <div className={classes.row}>
                    <Button
                      type="button"
                      variant="primary"
                      onClick={(event) => {
                        event.stopPropagation();
                        setEditing(publication);
                      }}
                    >
                      {publication.status === PublicationStatus.SCHEDULED
                        ? tr(I18N_KEYS.OPEN_POST)
                        : tr(I18N_KEYS.EDIT_POST)}
                    </Button>
                    <div className={classes.grow} />
                    {(publication.status === PublicationStatus.DRAFT ||
                      publication.status === PublicationStatus.FAILED) && (
                      <Button
                        type="button"
                        variant="danger-quiet"
                        disabled={!!busy}
                        onClick={(event) => {
                          event.stopPropagation();
                          if (!confirm(tr(I18N_KEYS.DISCARD_POST_RETURN_IMAGES))) return;
                          run(
                            "del-" + publication.id,
                            async () => {
                              await api(`/api/publications/${publication.id}`, { method: "DELETE" });
                              await reloadAll();
                              notify(tr(I18N_KEYS.RETURNED_IMAGES_TO_STUDIO));
                            },
                            (message) => notify(message, "error"),
                          );
                        }}
                      >
                        {tr(I18N_KEYS.DISCARD)}
                      </Button>
                    )}
                  </div>
                </div>
              </Card>
            );
          }}
        </InfiniteList>
      )}
      {picking && (
        <NewPostPicker
          ready={readyResults}
          notify={notify}
          onClose={() => setPicking(false)}
          onCreate={(resultIds) =>
            run(
              "create",
              async () => {
                const createdPublication: Publication = await api<Publication>("/api/publications", {
                  json: { resultIds },
                });
                setPicking(false);
                await reloadAll();
                setView(PublicationStatus.DRAFT);
                setEditing(createdPublication);
              },
              (message) => notify(message, "error"),
            )
          }
        />
      )}
      {editing && (
        <PostModal
          pub={editing}
          results={results}
          ready={readyResults}
          status={status}
          go={go}
          notify={notify}
          bestHours={bestHoursOf(allPublications, metrics)}
          onClose={async (changed) => {
            setEditing(null);
            if (changed) await reloadAll();
          }}
        />
      )}
    </section>
  );
}
