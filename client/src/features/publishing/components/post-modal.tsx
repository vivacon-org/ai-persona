import classes from "@/features/publishing/styles/classes";
import { joinClasses } from "@/shared/styles/join-classes";
import { I18N_KEYS, tr, translateExternalText } from "@/shared/i18n";
import { translatePostCheck } from "@/features/publishing/utils/translate-post-check";
import type { Network, Notify, State, Status, TabProps } from "@/shared/types";
import {
  Chip,
  CloseButton,
  FeatureNotice,
  IconButton,
  MediaThumbnail,
  Modal,
  ModalHeader,
  StatusMessage,
  Working,
  Button,
  NativeSelect,
} from "@/shared/components";
import { featureOf, featureReady, isVideoFile, networkName, publicationPreviews } from "@/shared/utils";
import { PublicationFormat, PublicationStatus } from "@/shared/enums";
import { useEffect, useState, type JSX } from "react";
import { api, openPersona, personaToName } from "@/shared/api";
import type { Offer, OffersView } from "@/features/earn";
import type { FlowResult } from "@/features/studio";
import { failureText } from "@/features/publishing/utils/failure-text";
import { fullCaption } from "@/features/publishing/utils/full-caption";
import { type Check, type Platform, type Publication, type PublishMode } from "@/features/publishing/types";
import { useBusy } from "@/shared/hooks";
import { UnconfirmedNetworks } from "./unconfirmed-networks";

const EDITABLE: readonly [
  "resultIds",
  "format",
  "caption",
  "hashtags",
  "altText",
  "locationId",
  "collaborators",
  "aiLabel",
  "paidPartnership",
  "offerId",
  "platforms",
] = [
  "resultIds",
  "format",
  "caption",
  "hashtags",
  "altText",
  "locationId",
  "collaborators",
  "aiLabel",
  "paidPartnership",
  "offerId",
  "platforms",
] as const;

function toLocalInput(timestampMs: number) {
  const localDate: Date = new Date(timestampMs - new Date(timestampMs).getTimezoneOffset() * 60_000);
  return localDate.toISOString().slice(0, 16);
}

/** The post editor: images, caption, hashtags, alt text, collaborators, platforms and when to post. */
export function PostModal({
  pub,
  results,
  ready,
  status,
  go,
  notify,
  onClose,
  bestHours,
}: {
  pub: Publication;
  results: FlowResult[];
  ready: FlowResult[];
  status: Status | null;
  go: TabProps["go"];
  notify: Notify;
  onClose: (changed: boolean) => void;
  bestHours: number[];
}): JSX.Element {
  const [publication, setPublicationState]: State<Publication> = useState(pub);
  const [savedKey, setSavedKey]: State<string> = useState(editableOf(pub)); // what the server has
  const [checks, setChecks]: State<Check[] | null> = useState<Check[] | null>(null);
  const loadChecks: () => Promise<void> = () =>
    api<Check[]>(`/api/publications/${pub.id}/check`)
      .then(setChecks)
      .catch(() => setChecks(null));
  const [offers, setOffers]: State<Offer[]> = useState<Offer[]>([]);
  useEffect(() => {
    loadChecks();
    api<OffersView>("/api/offers")
      .then((view) => setOffers(view.offers))
      .catch(() => setOffers([])); // the post can still be edited; its offer stays as it is
  }, []);
  /** Every answer from the server is the saved state. */
  const applySavedPublication: (saved: Publication) => void = (saved: Publication) => {
    setPublicationState(saved);
    setSavedKey(editableOf(saved));
    loadChecks();
  };
  const isDirty: boolean = editableOf(publication) !== savedKey;
  const [tagText, setTagText]: State<string> = useState("");
  const [note, setNote]: State<string> = useState("");
  const [mode, setMode]: State<PublishMode> = useState<PublishMode>(
    pub.status === PublicationStatus.SCHEDULED ? "schedule" : "now",
  );
  const [when, setWhen]: State<string> = useState(toLocalInput(pub.scheduledAt ?? Date.now() + 3_600_000));
  const [busy, run]: readonly [
    string | null,
    (key: string, action: () => Promise<void>, onError: (message: string) => void) => Promise<void>,
  ] = useBusy();
  const autoPublish: boolean = !!status?.autoPublish;
  const offered: Network[] = featureOf(status, "publish")?.networks ?? [];
  // A network that was disconnected or left out since can still be taken off the post.
  const networks: Network[] = [
    ...offered,
    ...publication.platforms
      .filter((id) => !offered.some((network) => network.id === id))
      .map((id) => ({ id, name: networkName(status, id), connected: false })),
  ];
  /** Named on the button when there are several, so nobody posts as the wrong one. */
  const persona: string | null = personaToName();
  const isLocked: boolean = !["draft", "failed"].includes(publication.status);
  const fileOf: (resultId: string) => string | undefined = (resultId: string) =>
    results.find((result) => result.id === resultId)?.file;
  const fullCaptionText: string = fullCaption(publication);

  const patchPublication: (updates: Partial<Publication>) => void = (updates: Partial<Publication>) =>
    setPublicationState({ ...publication, ...updates });
  const save: (over?: Partial<Publication>) => Promise<void> = async (over = {}) =>
    applySavedPublication(
      await api<Publication>(`/api/publications/${publication.id}`, {
        method: "PATCH",
        json: {
          resultIds: publication.resultIds,
          format: publication.format ?? null,
          caption: publication.caption,
          hashtags: publication.hashtags,
          altText: publication.altText,
          locationId: publication.locationId || null,
          collaborators: publication.collaborators,
          aiLabel: publication.aiLabel,
          paidPartnership: publication.paidPartnership,
          offerId: publication.offerId,
          platforms: publication.platforms,
          ...over,
        },
      }),
    );
  /** Closing never loses edits: they are saved first. If saving fails, the editor stays open. */
  const handleClose: () => void = () => {
    if (busy) return;
    if (isLocked || !isDirty) return onClose(true);
    run(
      "close",
      async () => {
        await save();
        notify(tr(I18N_KEYS.DRAFT_SAVED));
        onClose(true);
      },
      (message) => {
        if (confirm(tr(I18N_KEYS.COULD_NOT_SAVE_CLOSE, { value1: message }))) onClose(true);
      },
    );
  };
  /** The user looked: the post is online there, or it is not and can be sent again. */
  const settle: (platform: Platform, online: boolean) => void = (platform, online) =>
    void run(
      "settle",
      async () => {
        if (isDirty) await save();
        const settled: Publication = await api<Publication>(`/api/publications/${publication.id}/settle`, {
          json: { platform, online },
        });
        if (settled.status !== PublicationStatus.PUBLISHED) return applySavedPublication(settled);
        notify(tr(I18N_KEYS.POSTED));
        onClose(true);
      },
      notifyError,
    );
  const leaveTo: TabProps["go"] = (tab) => {
    handleClose();
    go(tab);
  };
  const notifyError: (message: string) => void = (message: string) => notify(message, "error");
  const moveMedia: (index: number, delta: number) => void = (index: number, delta: number) => {
    const nextResultIds: string[] = [...publication.resultIds];
    const currentId: string | undefined = nextResultIds[index];
    const targetId: string | undefined = nextResultIds[index + delta];
    if (currentId === undefined || targetId === undefined) return;
    nextResultIds[index] = targetId;
    nextResultIds[index + delta] = currentId;
    patchPublication({ resultIds: nextResultIds });
  };
  const addTags: (text: string) => void = (text: string) => {
    const tags: string[] = text
      .split(/[\s,]+/)
      .map((tag) => tag.replace(/^#/, "").toLowerCase())
      .filter(Boolean);
    patchPublication({ hashtags: [...new Set([...publication.hashtags, ...tags])] });
    setTagText("");
  };

  const isCaptionOverLimit: boolean = fullCaptionText.length > 2200;
  const errors: Check[] = checks?.filter((check) => check.level === "error") ?? [];
  const media: {
    type: "IMAGE" | "VIDEO";
    url: string | null;
    thumbnailUrl: string | null;
    label: string;
    originalUrl?: string;
    id: string;
  }[] = publicationPreviews(publication.resultIds, fileOf);
  const availableMedia: FlowResult[] = ready.filter((result) => !publication.resultIds.includes(result.id));
  return (
    <Modal title={tr(I18N_KEYS.POST_EDITOR)} onClose={handleClose}>
      <ModalHeader
        heading={isLocked ? tr(I18N_KEYS.SCHEDULED_POST) : tr(I18N_KEYS.POST_EDITOR)}
        onClose={handleClose}
        closeLabel={tr(I18N_KEYS.CLOSE_AND_SAVE)}
      >
        {isDirty && !isLocked && (
          <span className={joinClasses(classes.small, classes.muted)}>{tr(I18N_KEYS.UNSAVED_CHANGES_SAVED_WHEN)}</span>
        )}
      </ModalHeader>
      <div className={classes.modalBody}>
        <div className={joinClasses(classes.col, classes.images)}>
          <label htmlFor="publication-format">{tr(I18N_KEYS.POST_FORMAT)}</label>
          <NativeSelect<PublicationFormat | "">
            id="publication-format"
            disabled={isLocked}
            value={publication.format ?? ""}
            onChange={(format) => patchPublication({ format: format || undefined })}
            options={[
              { value: "", label: tr(I18N_KEYS.AUTOMATIC) },
              { value: PublicationFormat.PHOTO, label: tr(I18N_KEYS.PHOTO) },
              { value: PublicationFormat.REEL, label: tr(I18N_KEYS.REEL) },
              { value: PublicationFormat.STORY, label: tr(I18N_KEYS.STORY) },
              { value: PublicationFormat.CAROUSEL, label: tr(I18N_KEYS.CAROUSEL) },
            ]}
          />
          <label>
            {tr(I18N_KEYS.MEDIA)}
            {publication.resultIds.length}/10)
          </label>
          <div className={joinClasses(classes.col, classes.postMediaStrip)}>
            {publication.resultIds.map((resultId, index) => (
              <div key={resultId} className={classes.imgRow}>
                <MediaThumbnail items={media} index={media.findIndex((item) => item.id === resultId)} />
                {!isLocked && (
                  <div className={classes.col}>
                    <IconButton size="sm" disabled={index === 0} onClick={() => moveMedia(index, -1)}>
                      ↑
                    </IconButton>
                    <IconButton
                      size="sm"
                      disabled={index === publication.resultIds.length - 1}
                      onClick={() => moveMedia(index, 1)}
                    >
                      ↓
                    </IconButton>
                    <CloseButton
                      size="sm"
                      disabled={publication.resultIds.length === 1}
                      onClick={() =>
                        patchPublication({ resultIds: publication.resultIds.filter((itemId) => itemId !== resultId) })
                      }
                    />
                  </div>
                )}
              </div>
            ))}
          </div>
          {!isLocked && availableMedia.length > 0 && publication.resultIds.length < 10 && (
            <NativeSelect
              aria-label={tr(I18N_KEYS.ADD_IMAGE)}
              value=""
              onChange={(id) => id && patchPublication({ resultIds: [...publication.resultIds, id] })}
              options={[
                { value: "", label: tr(I18N_KEYS.ADD_IMAGE) },
                ...availableMedia.map((result, index) => ({
                  value: result.id,
                  label: `${tr(isVideoFile(result.file) ? I18N_KEYS.VIDEO : I18N_KEYS.IMAGE)} ${index + 1}`,
                })),
              ]}
            />
          )}
        </div>
        <div className={joinClasses(classes.col, classes.grow)}>
          {publication.resultIds.some((id) => Boolean(results.find((result) => result.id === id)?.candidateId)) && (
            <div className={classes.row}>
              <span className={joinClasses(classes.muted, classes.small)}>{tr(I18N_KEYS.FILL_FROM)}</span>
              <Button
                disabled={isLocked || !!busy}
                title={tr(I18N_KEYS.WRITTEN_TOGETHER_FLOW_PROMPT)}
                onClick={() =>
                  run(
                    "draft",
                    async () => {
                      await save();
                      applySavedPublication(
                        await api<Publication>(`/api/publications/${publication.id}/fill/draft`, { method: "POST" }),
                      );
                    },
                    notifyError,
                  )
                }
              >
                {tr(I18N_KEYS.AI_DRAFT)}
              </Button>
              <Button
                disabled={isLocked || !!busy}
                title={tr(I18N_KEYS.TREND_POST_S_OWN)}
                onClick={() =>
                  run(
                    "orig",
                    async () => {
                      await save();
                      applySavedPublication(
                        await api<Publication>(`/api/publications/${publication.id}/fill/original`, { method: "POST" }),
                      );
                    },
                    notifyError,
                  )
                }
              >
                {tr(I18N_KEYS.ORIGINAL_POST)}
              </Button>
            </div>
          )}
          <details>
            <summary className={joinClasses(classes.small, classes.muted)}>{tr(I18N_KEYS.NEW_AI_CAPTION_USES)}</summary>
            <FeatureNotice status={status} feature="text-ai" go={leaveTo} />
            <div className={classes.row}>
              <input
                className={classes.grow}
                disabled={isLocked}
                placeholder={tr(I18N_KEYS.NOTE_AI_OPTIONAL_E)}
                value={note}
                onChange={(event) => setNote(event.target.value)}
              />
              <Button
                disabled={isLocked || !!busy || !featureReady(status, "text-ai")}
                onClick={() =>
                  run(
                    "ai",
                    async () => {
                      await save();
                      applySavedPublication(
                        await api<Publication>(`/api/publications/${publication.id}/caption`, { json: { note } }),
                      );
                    },
                    notifyError,
                  )
                }
              >
                {busy === "ai" ? tr(I18N_KEYS.WRITING) : tr(I18N_KEYS.WRITE_NEW)}
              </Button>
            </div>
          </details>
          {busy === "ai" && (
            <Working hint={tr(I18N_KEYS.USUALLY_2_10_S)} steps={[[tr(I18N_KEYS.AI_WRITING_NEW_CAPTION), 30]]} />
          )}
          <label>
            {tr(I18N_KEYS.CAPTION)}{" "}
            <span className={joinClasses(classes.small, isCaptionOverLimit ? classes.errorText : classes.muted)}>
              {fullCaptionText.length}
              {tr(I18N_KEYS.NUMBER_2200_WITH_HASHTAGS)}
            </span>
          </label>
          <textarea
            rows={5}
            disabled={isLocked}
            value={publication.caption}
            onChange={(event) => patchPublication({ caption: event.target.value })}
          />
          <label>
            {tr(I18N_KEYS.HASHTAGS)}{" "}
            <span
              className={joinClasses(
                classes.small,
                publication.hashtags.length > 30
                  ? classes.errorText
                  : publication.hashtags.length > 15
                    ? classes.warnText
                    : classes.muted,
              )}
            >
              {publication.hashtags.length}/30
              {publication.hashtags.length > 15 ? " " + tr(I18N_KEYS.NUMBER_5_10_FOCUSED) : ""}
            </span>
          </label>
          <div className={classes.chips}>
            {publication.hashtags.map((tag) => (
              <Chip
                key={tag}
                {...(!isLocked
                  ? {
                      removeLabel: tr(I18N_KEYS.REMOVE_HASHTAG_VALUE1, { value1: tag }),
                      onRemove: () =>
                        patchPublication({
                          hashtags: publication.hashtags.filter((existingTag) => existingTag !== tag),
                        }),
                    }
                  : {})}
              >
                #{tag}
              </Chip>
            ))}
            {!isLocked && (
              <input
                placeholder={tr(I18N_KEYS.ADD_PRESS_ENTER)}
                value={tagText}
                onChange={(event) => setTagText(event.target.value)}
                onKeyDown={(event) => event.key === "Enter" && addTags(tagText)}
                onBlur={() => tagText && addTags(tagText)}
              />
            )}
          </div>
          <label>
            {tr(I18N_KEYS.ALT_TEXT)}{" "}
            <span className={joinClasses(classes.muted, classes.small)}>{tr(I18N_KEYS.PEOPLE_WHO_CAN_T)}</span>
          </label>
          <input
            disabled={isLocked}
            value={publication.altText}
            onChange={(event) => patchPublication({ altText: event.target.value })}
          />
          <div className={classes.row}>
            <div className={joinClasses(classes.col, classes.grow)}>
              <label>
                {tr(I18N_KEYS.COLLABORATORS)}{" "}
                <span className={joinClasses(classes.muted, classes.small)}>{tr(I18N_KEYS.UP_TO_3_USERNAMES)}</span>
              </label>
              <input
                disabled={isLocked}
                value={publication.collaborators.join(", ")}
                placeholder={tr(I18N_KEYS.USERNAME1_USERNAME2)}
                onChange={(event) =>
                  patchPublication({ collaborators: event.target.value.split(/[\s,]+/).filter(Boolean) })
                }
              />
            </div>
            <div className={joinClasses(classes.col, classes.grow)}>
              <label>
                {tr(I18N_KEYS.LOCATION_ID)}{" "}
                <span className={joinClasses(classes.muted, classes.small)}>
                  {tr(I18N_KEYS.OPTIONAL_FACEBOOK_PLACE_ID)}
                </span>
              </label>
              <input
                disabled={isLocked}
                value={publication.locationId ?? ""}
                onChange={(event) => patchPublication({ locationId: event.target.value || null })}
              />
            </div>
          </div>
          <label htmlFor="publication-offer">
            {tr(I18N_KEYS.POST_PROMOTES)}{" "}
            <span className={joinClasses(classes.muted, classes.small)}>{tr(I18N_KEYS.POST_PROMOTES_HINT)}</span>
          </label>
          <div className={classes.row}>
            <NativeSelect
              id="publication-offer"
              className={classes.grow}
              disabled={isLocked || !!busy}
              value={publication.offerId ?? ""}
              // Saved at once: the server then marks the caption as an ad, and the user sees it before posting.
              onChange={(id) => void run("offer", () => save({ offerId: id || null }), notifyError)}
              options={[
                { value: "", label: tr(I18N_KEYS.POST_PROMOTES_NOTHING) },
                ...offers.map((offer) => ({ value: offer.id, label: offer.title })),
                ...(publication.offerId && !offers.some((offer) => offer.id === publication.offerId)
                  ? [{ value: publication.offerId, label: tr(I18N_KEYS.POST_PROMOTES_UNKNOWN) }]
                  : []),
              ]}
            />
            <Button onClick={() => leaveTo("earn")}>{tr(I18N_KEYS.ADD_OFFER)}</Button>
          </div>
          <label>
            {tr(I18N_KEYS.POST_LABELS)}{" "}
            <span className={joinClasses(classes.muted, classes.small)}>{tr(I18N_KEYS.POST_LABELS_HINT)}</span>
          </label>
          <div className={classes.row}>
            <label className={classes.check}>
              <input
                type="checkbox"
                disabled={isLocked}
                checked={publication.aiLabel}
                onChange={(event) => patchPublication({ aiLabel: event.target.checked })}
              />
              {tr(I18N_KEYS.LABEL_AI_GENERATED)}
            </label>
            <label className={classes.check}>
              <input
                type="checkbox"
                disabled={isLocked}
                checked={publication.paidPartnership}
                onChange={(event) => patchPublication({ paidPartnership: event.target.checked })}
              />
              {tr(I18N_KEYS.LABEL_PAID_PARTNERSHIP)}
            </label>
          </div>
          <label>{tr(I18N_KEYS.POST_TO)}</label>
          <FeatureNotice status={status} feature="publish" go={leaveTo} />
          <div className={classes.row}>
            {networks.map(({ id: platformId, name, connected }) => (
              <label key={platformId} className={classes.check}>
                <input
                  type="checkbox"
                  disabled={isLocked}
                  checked={publication.platforms.includes(platformId)}
                  onChange={(event) =>
                    patchPublication({
                      platforms: event.target.checked
                        ? [...publication.platforms, platformId]
                        : publication.platforms.filter((existingPlatform) => existingPlatform !== platformId),
                    })
                  }
                />
                {connected ? name : tr(I18N_KEYS.NAME_NOT_CONNECTED, { value1: name })}
              </label>
            ))}
          </div>
          <label>{tr(I18N_KEYS.WHEN)}</label>
          <div className={classes.row}>
            {(["now", "schedule"] as PublishMode[]).map((publishMode) => (
              <label key={publishMode} className={joinClasses(classes.check, !autoPublish ? classes.disabled : "")}>
                <input
                  type="radio"
                  name="mode"
                  disabled={isLocked || !autoPublish}
                  checked={mode === publishMode}
                  onChange={() => setMode(publishMode)}
                />
                {publishMode === "now" ? tr(I18N_KEYS.POST_NOW) : tr(I18N_KEYS.SCHEDULE)}
              </label>
            ))}
            {mode === "schedule" && (
              <input
                type="datetime-local"
                disabled={isLocked}
                min={toLocalInput(Date.now() + 60_000)}
                value={when}
                onChange={(event) => setWhen(event.target.value)}
              />
            )}
          </div>
          {mode === "schedule" && bestHours.length > 0 && (
            <div className={joinClasses(classes.small, classes.muted)}>
              {tr(I18N_KEYS.BEST_HOURS_SO_FAR)}{" "}
              {bestHours.map((hour) => (
                <Button
                  key={hour}
                  type="button"
                  className={joinClasses(classes.chip, classes.action)}
                  disabled={isLocked}
                  onClick={() => {
                    const targetDate: Date = new Date();
                    targetDate.setHours(hour, 0, 0, 0);
                    if (targetDate.getTime() < Date.now() + 60_000) targetDate.setDate(targetDate.getDate() + 1);
                    setWhen(toLocalInput(targetDate.getTime()));
                  }}
                >
                  {String(hour).padStart(2, "0")}:00
                </Button>
              ))}
            </div>
          )}
          {publication.status === PublicationStatus.FAILED && (
            <StatusMessage tone="error">
              {tr(I18N_KEYS.LAST_TRY_FAILED)} {failureText(publication, status)}
            </StatusMessage>
          )}
          <UnconfirmedNetworks
            publication={publication}
            nameOf={(platform) => networkName(status, platform)}
            busy={!!busy}
            onAnswer={settle}
          />
          <label>
            {tr(I18N_KEYS.CHECKS_BEFORE_POSTING)}{" "}
            {isDirty && (
              <span className={joinClasses(classes.muted, classes.small)}>{tr(I18N_KEYS.LAST_SAVED_VERSION)}</span>
            )}
          </label>
          {checks === null ? (
            <p className={joinClasses(classes.small, classes.muted)}>{tr(I18N_KEYS.CHECKING)}</p>
          ) : checks.length === 0 ? (
            <p className={joinClasses(classes.small, classes.okText)}>{tr(I18N_KEYS.ALL_GOOD_WITH_CHECK)}</p>
          ) : (
            <ul className={classes.checks}>
              {checks.map((check) => (
                <li key={check.text} className={classes[check.level]}>
                  {check.level === "error" ? "✕" : "!"} {translatePostCheck(check.text)}
                </li>
              ))}
            </ul>
          )}
          {errors.length > 0 && (
            <p className={joinClasses(classes.small, classes.muted)}>{tr(I18N_KEYS.ERRORS_BLOCK_AUTO_POSTING)}</p>
          )}
          <label>{tr(I18N_KEYS.PREVIEW)}</label>
          <div className={classes.phone}>
            <div className={classes.phoneHead}>
              <span className={classes.avatar} /> <b>{openPersona()?.name}</b>
            </div>
            {media.length ? (
              <MediaThumbnail items={media} index={0} />
            ) : (
              <div className={classes.expired}>{tr(I18N_KEYS.NO_MEDIA)}</div>
            )}
            {publication.resultIds.length > 1 && (
              <div className={classes.dots}>
                {publication.resultIds.map((resultId, index) => (
                  <span key={resultId} className={index === 0 ? classes.on : ""} />
                ))}
              </div>
            )}
            <p className={classes.phoneCaption}>
              <b>{openPersona()?.name}</b>{" "}
              {fullCaptionText ? (
                fullCaptionText.length > 125 ? (
                  fullCaptionText.slice(0, 125) + tr(I18N_KEYS.MORE)
                ) : (
                  fullCaptionText
                )
              ) : (
                <span className={classes.muted}>{tr(I18N_KEYS.EMPTY_CAPTION)}</span>
              )}
            </p>
          </div>
        </div>
      </div>
      <footer className={classes.bar}>
        {!isLocked && (
          <Button
            variant="danger-quiet"
            disabled={!!busy}
            onClick={() => {
              if (!confirm(tr(I18N_KEYS.DISCARD_POST_RETURN_IMAGES))) return;
              run(
                "del",
                async () => {
                  await api(`/api/publications/${publication.id}`, { method: "DELETE" });
                  onClose(true);
                  notify(tr(I18N_KEYS.RETURNED_IMAGES_TO_STUDIO));
                },
                notifyError,
              );
            }}
          >
            {tr(I18N_KEYS.DISCARD_POST)}
          </Button>
        )}
        <div className={classes.grow} />
        {isLocked ? (
          <Button
            onClick={() =>
              run(
                "unschedule",
                async () => {
                  applySavedPublication(
                    await api<Publication>(`/api/publications/${publication.id}/unschedule`, { method: "POST" }),
                  );
                },
                notifyError,
              )
            }
          >
            {tr(I18N_KEYS.CANCEL_SCHEDULE_BACK_DRAFT)}
          </Button>
        ) : (
          <>
            <Button
              disabled={!!busy}
              onClick={() =>
                run(
                  "save",
                  async () => {
                    await save();
                    notify(tr(I18N_KEYS.SAVED));
                  },
                  notifyError,
                )
              }
            >
              {tr(I18N_KEYS.SAVE_DRAFT)}
            </Button>
            <Button
              variant="primary"
              disabled={!!busy || (isDirty ? false : errors.length > 0)}
              title={errors.length ? tr(I18N_KEYS.FIX_ERRORS_ABOVE_FIRST) : undefined}
              onClick={() =>
                run(
                  "submit",
                  async () => {
                    await save();
                    const submitted: Publication = await api<Publication>(
                      `/api/publications/${publication.id}/submit`,
                      {
                        json: { mode, scheduledAt: mode === "schedule" ? new Date(when).getTime() : undefined },
                      },
                    );
                    notify(
                      submitted.status === PublicationStatus.PUBLISHED
                        ? tr(I18N_KEYS.POSTED)
                        : submitted.status === PublicationStatus.SCHEDULED
                          ? tr(I18N_KEYS.SCHEDULED_UPPERCASE)
                          : tr(I18N_KEYS.STATUS_VALUE1, { value1: translateExternalText(submitted.status) }),
                      submitted.status === PublicationStatus.FAILED ? "error" : "ok",
                    );
                    if (submitted.status === PublicationStatus.FAILED) applySavedPublication(submitted);
                    else onClose(true);
                  },
                  notifyError,
                )
              }
            >
              {busy === "submit"
                ? tr(I18N_KEYS.WORKING)
                : persona
                  ? tr(mode === "now" ? I18N_KEYS.POST_NOW_AS_VALUE1 : I18N_KEYS.SCHEDULE_AS_VALUE1, {
                      value1: persona,
                    })
                  : tr(mode === "now" ? I18N_KEYS.POST_NOW : I18N_KEYS.SCHEDULE)}
            </Button>
          </>
        )}
      </footer>
    </Modal>
  );
}

const editableOf: (publication: Publication) => string = (publication: Publication) =>
  JSON.stringify(EDITABLE.map((fieldKey) => publication[fieldKey]));
