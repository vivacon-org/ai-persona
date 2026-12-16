import classes from "../styles/classes";
import { joinClasses } from "@/shared/styles/join-classes";
import { type TranslationKey, I18N_KEYS, tr, translateExternalText } from "@/shared/i18n";
import { translatePostCheck } from "../utils/translate-post-check";
import type { State, Notify } from "@/shared/types";
import { MediaThumbnail, Modal, ModalHeader, Working, Button, ButtonLink, NativeSelect } from "@/shared/components";
import { publicationPreviews, mediaUrl, copy, isVideoFile } from "@/shared/utils";
import { PublicationFormat, PublicationStatus } from "@/shared/enums";
import { useEffect, useState } from "react";
import { api } from "@/shared/api";
import type { FlowResult } from "@/features/studio";
import { fullCaption } from "../utils/full-caption";
import { type Check, type Platform, type Publication, type PublishMode } from "../types";
import { useBusy } from "@/shared/hooks";

const PLATFORMS: [Platform, TranslationKey][] = [
  ["instagram", I18N_KEYS.INSTAGRAM],
  ["facebook", I18N_KEYS.FACEBOOK_PAGE],
];

const EDITABLE: readonly [
  "resultIds",
  "format",
  "caption",
  "hashtags",
  "altText",
  "locationId",
  "collaborators",
  "platforms",
] = ["resultIds", "format", "caption", "hashtags", "altText", "locationId", "collaborators", "platforms"] as const;

function toLocalInput(timestampMs: number) {
  const localDate: Date = new Date(timestampMs - new Date(timestampMs).getTimezoneOffset() * 60_000);
  return localDate.toISOString().slice(0, 16);
}

/** The post editor: images, caption, hashtags, alt text, collaborators, platforms and when to post. */
export function PostModal({
  pub,
  results,
  ready,
  autoPublish,
  notify,
  onClose,
  bestHours,
}: {
  pub: Publication;
  results: FlowResult[];
  ready: FlowResult[];
  autoPublish: boolean;
  notify: Notify;
  onClose: (changed: boolean) => void;
  bestHours: number[];
}) {
  const [publication, setPublicationState]: State<Publication> = useState(pub);
  const [savedKey, setSavedKey]: State<string> = useState(editableOf(pub)); // what the server has
  const [checks, setChecks]: State<Check[] | null> = useState<Check[] | null>(null);
  const loadChecks: () => Promise<void> = () =>
    api<Check[]>(`/api/publications/${pub.id}/check`)
      .then(setChecks)
      .catch(() => setChecks(null));
  useEffect(() => {
    loadChecks();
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
    pub.status === PublicationStatus.SCHEDULED ? "schedule" : autoPublish ? "now" : "manual",
  );
  const [when, setWhen]: State<string> = useState(toLocalInput(pub.scheduledAt ?? Date.now() + 3_600_000));
  const [permalink, setPermalink]: State<string> = useState("");
  const [busy, run]: readonly [
    string | null,
    (key: string, action: () => Promise<void>, onError: (message: string) => void) => Promise<void>,
  ] = useBusy();
  const isLocked: boolean = !["draft", "failed"].includes(publication.status);
  const fileOf: (resultId: string) => string | undefined = (resultId: string) =>
    results.find((result) => result.id === resultId)?.file;
  const fullCaptionText: string = fullCaption(publication);

  const patchPublication: (updates: Partial<Publication>) => void = (updates: Partial<Publication>) =>
    setPublicationState({ ...publication, ...updates });
  const save: () => Promise<void> = async () =>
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
          platforms: publication.platforms,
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
                    <Button disabled={index === 0} onClick={() => moveMedia(index, -1)}>
                      ↑
                    </Button>
                    <Button disabled={index === publication.resultIds.length - 1} onClick={() => moveMedia(index, 1)}>
                      ↓
                    </Button>
                    <Button
                      disabled={publication.resultIds.length === 1}
                      onClick={() =>
                        patchPublication({ resultIds: publication.resultIds.filter((itemId) => itemId !== resultId) })
                      }
                    >
                      ✕
                    </Button>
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
          <details>
            <summary className={joinClasses(classes.small, classes.muted)}>{tr(I18N_KEYS.NEW_AI_CAPTION_USES)}</summary>
            <div className={classes.row}>
              <input
                className={classes.grow}
                disabled={isLocked}
                placeholder={tr(I18N_KEYS.NOTE_AI_OPTIONAL_E)}
                value={note}
                onChange={(event) => setNote(event.target.value)}
              />
              <Button
                disabled={isLocked || !!busy}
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
            <Working hint={tr(I18N_KEYS.USUALLY_2_10_S)} steps={[[tr(I18N_KEYS.GEMINI_WRITING_NEW_CAPTION), 30]]} />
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
              <span key={tag} className={classes.chip}>
                #{tag}
                {!isLocked && (
                  <Button
                    type="button"
                    className={classes.chipX}
                    aria-label={tr(I18N_KEYS.REMOVE_HASHTAG_VALUE1, { value1: tag })}
                    onClick={() =>
                      patchPublication({ hashtags: publication.hashtags.filter((existingTag) => existingTag !== tag) })
                    }
                  >
                    ×
                  </Button>
                )}
              </span>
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
          <label>{tr(I18N_KEYS.POST_TO)}</label>
          <div className={classes.row}>
            {PLATFORMS.map(([platformId, label]) => (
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
                {tr(label)}
              </label>
            ))}
          </div>
          <label>{tr(I18N_KEYS.WHEN)}</label>
          <div className={classes.row}>
            {(["now", "schedule", "manual"] as PublishMode[]).map((publishMode) => (
              <label
                key={publishMode}
                className={joinClasses(classes.check, publishMode !== "manual" && !autoPublish ? classes.disabled : "")}
              >
                <input
                  type="radio"
                  name="mode"
                  disabled={isLocked || (publishMode !== "manual" && !autoPublish)}
                  checked={mode === publishMode}
                  onChange={() => setMode(publishMode)}
                />
                {publishMode === "now"
                  ? tr(I18N_KEYS.POST_NOW)
                  : publishMode === "schedule"
                    ? tr(I18N_KEYS.SCHEDULE)
                    : tr(I18N_KEYS.MANUAL_I_POST_MYSELF)}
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
            <div className={classes.error}>
              {tr(I18N_KEYS.LAST_TRY_FAILED)}{" "}
              {publication.results
                .filter((result) => !result.ok)
                .map((result) => `${result.platform}: ${result.error}`)
                .join("; ")}
            </div>
          )}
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
          {errors.length > 0 && mode !== "manual" && (
            <p className={joinClasses(classes.small, classes.muted)}>{tr(I18N_KEYS.ERRORS_BLOCK_AUTO_POSTING)}</p>
          )}
          <label>{tr(I18N_KEYS.PREVIEW)}</label>
          <div className={classes.phone}>
            <div className={classes.phoneHead}>
              <span className={classes.avatar} /> <b>melitaceline.mt</b>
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
              <b>melitaceline.mt</b>{" "}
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
        ) : mode === "manual" ? (
          <>
            <Button onClick={() => copy(fullCaptionText).then(() => notify(tr(I18N_KEYS.CAPTION_COPIED)))}>
              {tr(I18N_KEYS.COPY_CAPTION)}
            </Button>
            {publication.resultIds.map(
              (resultId, index) =>
                fileOf(resultId) && (
                  <ButtonLink
                    key={resultId}

                    href={mediaUrl(fileOf(resultId)!)}
                    download={`post-${index + 1}`}
                  >
                    {isVideoFile(fileOf(resultId)!) ? tr(I18N_KEYS.VIDEO) : tr(I18N_KEYS.IMAGE)} {index + 1}
                  </ButtonLink>
                ),
            )}
            <input
              placeholder={tr(I18N_KEYS.INSTAGRAM_POST_LINK_INSIGHTS)}
              value={permalink}
              onChange={(event) => setPermalink(event.target.value)}
            />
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
              disabled={!!busy}
              onClick={() =>
                run(
                  "posted",
                  async () => {
                    await save();
                    await api(`/api/publications/${publication.id}/posted`, { json: { permalink } });
                    notify(tr(I18N_KEYS.MARKED_POSTED_SEE_POSTS));
                    onClose(true);
                  },
                  notifyError,
                )
              }
            >
              {tr(I18N_KEYS.MARK_AS_POSTED)}
            </Button>
          </>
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
                : mode === "now"
                  ? tr(I18N_KEYS.POST_NOW)
                  : tr(I18N_KEYS.SCHEDULE)}
            </Button>
          </>
        )}
      </footer>
    </Modal>
  );
}

const editableOf: (publication: Publication) => string = (publication: Publication) =>
  JSON.stringify(EDITABLE.map((fieldKey) => publication[fieldKey]));
