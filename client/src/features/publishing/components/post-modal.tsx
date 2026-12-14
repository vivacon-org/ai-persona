import { type TranslationKey, I18N_KEYS, tr, translateExternalText } from "@/shared/i18n";
import { translatePostCheck } from "../utils/translate-post-check";
import type { State, Notify } from "@/shared/types";
import { MediaThumbnail, Modal, Working } from "@/shared/components";
import { publicationPreviews, mediaUrl, copy, isVideoFile } from "@/shared/utils";
import "@/features/publishing/styles/publishing.scss";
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
  return (
    <Modal title={tr(I18N_KEYS.POST_EDITOR)} onClose={handleClose}>
      <header className="bar">
        <h2>{isLocked ? tr(I18N_KEYS.SCHEDULED_POST) : tr(I18N_KEYS.POST_EDITOR)}</h2>
        {isDirty && !isLocked && <span className="small muted">{tr(I18N_KEYS.UNSAVED_CHANGES_SAVED_WHEN)}</span>}
        <div className="grow" />
        <button className="close" onClick={handleClose} aria-label={tr(I18N_KEYS.CLOSE_AND_SAVE)}>
          ✕
        </button>
      </header>
      <div className="modal-body">
        <div className="col images">
          <label htmlFor="publication-format">{tr(I18N_KEYS.POST_FORMAT)}</label>
          <select
            id="publication-format"
            disabled={isLocked}
            value={publication.format ?? ""}
            onChange={(event) =>
              patchPublication({ format: (event.currentTarget.value || undefined) as PublicationFormat | undefined })
            }
          >
            <option value="">{tr(I18N_KEYS.AUTOMATIC)}</option>
            <option value={PublicationFormat.PHOTO}>{tr(I18N_KEYS.PHOTO)}</option>
            <option value={PublicationFormat.REEL}>{tr(I18N_KEYS.REEL)}</option>
            <option value={PublicationFormat.STORY}>{tr(I18N_KEYS.STORY)}</option>
            <option value={PublicationFormat.CAROUSEL}>{tr(I18N_KEYS.CAROUSEL)}</option>
          </select>
          <label>
            {tr(I18N_KEYS.MEDIA)}
            {publication.resultIds.length}/10)
          </label>
          {publication.resultIds.map((resultId, index) => (
            <div key={resultId} className="img-row">
              <MediaThumbnail items={media} index={media.findIndex((item) => item.id === resultId)} />
              {!isLocked && (
                <div className="col">
                  <button disabled={index === 0} onClick={() => moveMedia(index, -1)}>
                    ↑
                  </button>
                  <button disabled={index === publication.resultIds.length - 1} onClick={() => moveMedia(index, 1)}>
                    ↓
                  </button>
                  <button
                    disabled={publication.resultIds.length === 1}
                    onClick={() =>
                      patchPublication({ resultIds: publication.resultIds.filter((itemId) => itemId !== resultId) })
                    }
                  >
                    ✕
                  </button>
                </div>
              )}
            </div>
          ))}
          {!isLocked &&
            ready.filter((result) => !publication.resultIds.includes(result.id)).length > 0 &&
            publication.resultIds.length < 10 && (
              <select
                value=""
                onChange={(event) =>
                  event.target.value && patchPublication({ resultIds: [...publication.resultIds, event.target.value] })
                }
              >
                <option value="">{tr(I18N_KEYS.ADD_IMAGE)}</option>
                {ready
                  .filter((result) => !publication.resultIds.includes(result.id))
                  .map((result, index) => (
                    <option key={result.id} value={result.id}>
                      {isVideoFile(result.file) ? tr(I18N_KEYS.VIDEO) : tr(I18N_KEYS.IMAGE)} {index + 1}
                    </option>
                  ))}
              </select>
            )}
        </div>
        <div className="col grow">
          <div className="row">
            <span className="muted small">{tr(I18N_KEYS.FILL_FROM)}</span>
            <button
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
            </button>
            <button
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
            </button>
          </div>
          <details>
            <summary className="small muted">{tr(I18N_KEYS.NEW_AI_CAPTION_USES)}</summary>
            <div className="row">
              <input
                className="grow"
                disabled={isLocked}
                placeholder={tr(I18N_KEYS.NOTE_AI_OPTIONAL_E)}
                value={note}
                onChange={(event) => setNote(event.target.value)}
              />
              <button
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
              </button>
            </div>
          </details>
          {busy === "ai" && (
            <Working hint={tr(I18N_KEYS.USUALLY_2_10_S)} steps={[[tr(I18N_KEYS.GEMINI_WRITING_NEW_CAPTION), 30]]} />
          )}
          <label>
            {tr(I18N_KEYS.CAPTION)}{" "}
            <span className={"small " + (isCaptionOverLimit ? "error-text" : "muted")}>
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
              className={
                "small " +
                (publication.hashtags.length > 30
                  ? "error-text"
                  : publication.hashtags.length > 15
                    ? "warn-text"
                    : "muted")
              }
            >
              {publication.hashtags.length}/30
              {publication.hashtags.length > 15 ? " " + tr(I18N_KEYS.NUMBER_5_10_FOCUSED) : ""}
            </span>
          </label>
          <div className="chips">
            {publication.hashtags.map((tag) => (
              <span key={tag} className="chip">
                #{tag}
                {!isLocked && (
                  <button
                    type="button"
                    className="chip-x"
                    aria-label={tr(I18N_KEYS.REMOVE_HASHTAG_VALUE1, { value1: tag })}
                    onClick={() =>
                      patchPublication({ hashtags: publication.hashtags.filter((existingTag) => existingTag !== tag) })
                    }
                  >
                    ×
                  </button>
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
            {tr(I18N_KEYS.ALT_TEXT)} <span className="muted small">{tr(I18N_KEYS.PEOPLE_WHO_CAN_T)}</span>
          </label>
          <input
            disabled={isLocked}
            value={publication.altText}
            onChange={(event) => patchPublication({ altText: event.target.value })}
          />
          <div className="row">
            <div className="col grow">
              <label>
                {tr(I18N_KEYS.COLLABORATORS)} <span className="muted small">{tr(I18N_KEYS.UP_TO_3_USERNAMES)}</span>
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
            <div className="col grow">
              <label>
                {tr(I18N_KEYS.LOCATION_ID)}{" "}
                <span className="muted small">{tr(I18N_KEYS.OPTIONAL_FACEBOOK_PLACE_ID)}</span>
              </label>
              <input
                disabled={isLocked}
                value={publication.locationId ?? ""}
                onChange={(event) => patchPublication({ locationId: event.target.value || null })}
              />
            </div>
          </div>
          <label>{tr(I18N_KEYS.POST_TO)}</label>
          <div className="row">
            {PLATFORMS.map(([platformId, label]) => (
              <label key={platformId} className="check">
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
          <div className="row">
            {(["now", "schedule", "manual"] as PublishMode[]).map((publishMode) => (
              <label
                key={publishMode}
                className={"check " + (publishMode !== "manual" && !autoPublish ? "disabled" : "")}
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
            <div className="small muted">
              {tr(I18N_KEYS.BEST_HOURS_SO_FAR)}{" "}
              {bestHours.map((hour) => (
                <button
                  key={hour}
                  type="button"
                  className="chip action"
                  disabled={isLocked}
                  onClick={() => {
                    const targetDate: Date = new Date();
                    targetDate.setHours(hour, 0, 0, 0);
                    if (targetDate.getTime() < Date.now() + 60_000) targetDate.setDate(targetDate.getDate() + 1);
                    setWhen(toLocalInput(targetDate.getTime()));
                  }}
                >
                  {String(hour).padStart(2, "0")}:00
                </button>
              ))}
            </div>
          )}
          {publication.status === PublicationStatus.FAILED && (
            <div className="error">
              {tr(I18N_KEYS.LAST_TRY_FAILED)}{" "}
              {publication.results
                .filter((result) => !result.ok)
                .map((result) => `${result.platform}: ${result.error}`)
                .join("; ")}
            </div>
          )}
          <label>
            {tr(I18N_KEYS.CHECKS_BEFORE_POSTING)}{" "}
            {isDirty && <span className="muted small">{tr(I18N_KEYS.LAST_SAVED_VERSION)}</span>}
          </label>
          {checks === null ? (
            <p className="small muted">{tr(I18N_KEYS.CHECKING)}</p>
          ) : checks.length === 0 ? (
            <p className="small ok-text">{tr(I18N_KEYS.ALL_GOOD_WITH_CHECK)}</p>
          ) : (
            <ul className="checks">
              {checks.map((check) => (
                <li key={check.text} className={check.level}>
                  {check.level === "error" ? "✕" : "!"} {translatePostCheck(check.text)}
                </li>
              ))}
            </ul>
          )}
          {errors.length > 0 && mode !== "manual" && (
            <p className="small muted">{tr(I18N_KEYS.ERRORS_BLOCK_AUTO_POSTING)}</p>
          )}
          <label>{tr(I18N_KEYS.PREVIEW)}</label>
          <div className="phone">
            <div className="phone-head">
              <span className="avatar" /> <b>melitaceline.mt</b>
            </div>
            {media.length ? (
              <MediaThumbnail items={media} index={0} />
            ) : (
              <div className="expired">{tr(I18N_KEYS.NO_MEDIA)}</div>
            )}
            {publication.resultIds.length > 1 && (
              <div className="dots">
                {publication.resultIds.map((resultId, index) => (
                  <span key={resultId} className={index === 0 ? "on" : ""} />
                ))}
              </div>
            )}
            <p className="phone-caption">
              <b>melitaceline.mt</b>{" "}
              {fullCaptionText ? (
                fullCaptionText.length > 125 ? (
                  fullCaptionText.slice(0, 125) + tr(I18N_KEYS.MORE)
                ) : (
                  fullCaptionText
                )
              ) : (
                <span className="muted">{tr(I18N_KEYS.EMPTY_CAPTION)}</span>
              )}
            </p>
          </div>
        </div>
      </div>
      <footer className="bar">
        {!isLocked && (
          <button
            className="danger quiet"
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
          </button>
        )}
        <div className="grow" />
        {isLocked ? (
          <button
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
          </button>
        ) : mode === "manual" ? (
          <>
            <button onClick={() => copy(fullCaptionText).then(() => notify(tr(I18N_KEYS.CAPTION_COPIED)))}>
              {tr(I18N_KEYS.COPY_CAPTION)}
            </button>
            {publication.resultIds.map(
              (resultId, index) =>
                fileOf(resultId) && (
                  <a
                    key={resultId}
                    className="button"
                    href={mediaUrl(fileOf(resultId)!)}
                    download={`post-${index + 1}`}
                  >
                    {isVideoFile(fileOf(resultId)!) ? tr(I18N_KEYS.VIDEO) : tr(I18N_KEYS.IMAGE)} {index + 1}
                  </a>
                ),
            )}
            <input
              placeholder={tr(I18N_KEYS.INSTAGRAM_POST_LINK_INSIGHTS)}
              value={permalink}
              onChange={(event) => setPermalink(event.target.value)}
            />
            <button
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
            </button>
            <button
              className="primary"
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
            </button>
          </>
        ) : (
          <>
            <button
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
            </button>
            <button
              className="primary"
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
            </button>
          </>
        )}
      </footer>
    </Modal>
  );
}

const editableOf: (publication: Publication) => string = (publication: Publication) =>
  JSON.stringify(EDITABLE.map((fieldKey) => publication[fieldKey]));
