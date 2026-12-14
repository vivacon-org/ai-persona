import { MediaThumbnail, publicationPreviews } from "@/shared/components/media-popup";
import "./publishing.css";
import { PublicationFormat } from "@/shared/lib/publication-format";
import { PublicationStatus } from "@/shared/lib/publication-status";
import { useEffect, useState } from "react";
import { api, mediaUrl } from "@/shared/api/api";
import type { FlowResult } from "@/features/studio";
import { fullCaption, type Check, type Platform, type Publication, type PublishMode } from "./api";
import { Modal, Working, copy, useBusy } from "@/shared/components/components";
import { isVideoFile } from "@/shared/lib/media-item";
import type { Notify } from "@/shared/types/tab";

const PLATFORMS: [Platform, string][] = [["instagram", "Instagram"], ["facebook", "Facebook Page"]];

const EDITABLE = ["resultIds", "format", "caption", "hashtags", "altText", "locationId", "collaborators", "platforms"] as const;

function toLocalInput(timestampMs: number) {
  const localDate = new Date(timestampMs - new Date(timestampMs).getTimezoneOffset() * 60_000);
  return localDate.toISOString().slice(0, 16);
}

/** The post editor: images, caption, hashtags, alt text, collaborators, platforms and when to post. */
export function PostModal({ pub, results, ready, autoPublish, notify, onClose, bestHours }: {
  pub: Publication; results: FlowResult[]; ready: FlowResult[]; autoPublish: boolean; notify: Notify;
  onClose: (changed: boolean) => void; bestHours: number[];
}) {
  const [publication, setPublicationState] = useState(pub);
  const [savedKey, setSavedKey] = useState(editableOf(pub)); // what the server has
  const [checks, setChecks] = useState<Check[] | null>(null);
  const loadChecks = () => api<Check[]>(`/api/publications/${pub.id}/check`).then(setChecks).catch(() => setChecks(null));
  useEffect(() => {
    loadChecks();
  }, []);
  /** Every answer from the server is the saved state. */
  const applySavedPublication = (saved: Publication) => {
    setPublicationState(saved);
    setSavedKey(editableOf(saved));
    loadChecks();
  };
  const isDirty = editableOf(publication) !== savedKey;
  const [tagText, setTagText] = useState("");
  const [note, setNote] = useState("");
  const [mode, setMode] = useState<PublishMode>(pub.status === PublicationStatus.SCHEDULED ? "schedule" : autoPublish ? "now" : "manual");
  const [when, setWhen] = useState(toLocalInput(pub.scheduledAt ?? Date.now() + 3_600_000));
  const [permalink, setPermalink] = useState("");
  const [busy, run] = useBusy();
  const isLocked = !["draft", "failed"].includes(publication.status);
  const fileOf = (resultId: string) => results.find((result) => result.id === resultId)?.file;
  const fullCaptionText = fullCaption(publication);

  const patchPublication = (updates: Partial<Publication>) => setPublicationState({ ...publication, ...updates });
  const save = async () =>
    applySavedPublication(await api<Publication>(`/api/publications/${publication.id}`, {
      method: "PATCH",
      json: { resultIds: publication.resultIds, format: publication.format ?? null, caption: publication.caption, hashtags: publication.hashtags, altText: publication.altText, locationId: publication.locationId || null,
        collaborators: publication.collaborators, platforms: publication.platforms },
    }));
  /** Closing never loses edits: they are saved first. If saving fails, the editor stays open. */
  const handleClose = () => {
    if (busy) return;
    if (isLocked || !isDirty) return onClose(true);
    run("close", async () => {
      await save();
      notify("Draft saved");
      onClose(true);
    }, (message) => {
      if (confirm(`Could not save: ${message}\n\nClose anyway and lose the changes?`)) onClose(true);
    });
  };
  const notifyError = (message: string) => notify(message, "error");
  const moveMedia = (index: number, delta: number) => {
    const nextResultIds = [...publication.resultIds];
    const currentId = nextResultIds[index];
    const targetId = nextResultIds[index + delta];
    if (currentId === undefined || targetId === undefined) return;
    nextResultIds[index] = targetId;
    nextResultIds[index + delta] = currentId;
    patchPublication({ resultIds: nextResultIds });
  };
  const addTags = (text: string) => {
    const tags = text.split(/[\s,]+/).map((tag) => tag.replace(/^#/, "").toLowerCase()).filter(Boolean);
    patchPublication({ hashtags: [...new Set([...publication.hashtags, ...tags])] });
    setTagText("");
  };

  const isCaptionOverLimit = fullCaptionText.length > 2200;
  const errors = checks?.filter((check) => check.level === "error") ?? [];
  const media = publicationPreviews(publication.resultIds, fileOf);
  return (
    <Modal title="Post editor" onClose={handleClose}>
        <header className="bar">
          <h2>{isLocked ? "Scheduled post" : "Post editor"}</h2>
          {isDirty && !isLocked && <span className="small muted">unsaved changes (saved when you close)</span>}
          <div className="grow" />
          <button className="close" onClick={handleClose} aria-label="Close and save">✕</button>
        </header>
        <div className="modal-body">
          <div className="col images">
            <label htmlFor="publication-format">Post format</label>
            <select id="publication-format" disabled={isLocked} value={publication.format ?? ""}
              onChange={(event) => patchPublication({ format: (event.currentTarget.value || undefined) as PublicationFormat | undefined })}>
              <option value="">Automatic</option>
              <option value={PublicationFormat.PHOTO}>Photo</option>
              <option value={PublicationFormat.REEL}>Reel</option>
              <option value={PublicationFormat.STORY}>Story</option>
              <option value={PublicationFormat.CAROUSEL}>Carousel</option>
            </select>
            <label>Media ({publication.resultIds.length}/10)</label>
            {publication.resultIds.map((resultId, index) => (
              <div key={resultId} className="img-row">
                <MediaThumbnail items={media} index={media.findIndex((item) => item.id === resultId)} />
                {!isLocked && (
                  <div className="col">
                    <button disabled={index === 0} onClick={() => moveMedia(index, -1)}>↑</button>
                    <button disabled={index === publication.resultIds.length - 1} onClick={() => moveMedia(index, 1)}>↓</button>
                    <button disabled={publication.resultIds.length === 1} onClick={() => patchPublication({ resultIds: publication.resultIds.filter((itemId) => itemId !== resultId) })}>✕</button>
                  </div>
                )}
              </div>
            ))}
            {!isLocked && ready.filter((result) => !publication.resultIds.includes(result.id)).length > 0 && publication.resultIds.length < 10 && (
              <select value="" onChange={(event) => event.target.value && patchPublication({ resultIds: [...publication.resultIds, event.target.value] })}>
                <option value="">+ Add image…</option>
                {ready.filter((result) => !publication.resultIds.includes(result.id)).map((result, index) => <option key={result.id} value={result.id}>{isVideoFile(result.file) ? "Video" : "Image"} {index + 1}</option>)}
              </select>
            )}
          </div>
          <div className="col grow">
            <div className="row">
              <span className="muted small">Fill from:</span>
              <button disabled={isLocked || !!busy} title="Written together with the Flow prompt. No AI call." onClick={() => run("draft", async () => {
                await save();
                applySavedPublication(await api<Publication>(`/api/publications/${publication.id}/fill/draft`, { method: "POST" }));
              }, notifyError)}>AI draft</button>
              <button disabled={isLocked || !!busy} title="The trend post's own caption and hashtags. No AI call." onClick={() => run("orig", async () => {
                await save();
                applySavedPublication(await api<Publication>(`/api/publications/${publication.id}/fill/original`, { method: "POST" }));
              }, notifyError)}>Original post</button>
            </div>
            <details>
              <summary className="small muted">New AI caption (uses 1 Gemini call)</summary>
              <div className="row">
                <input className="grow" disabled={isLocked} placeholder="Note for the AI (optional), e.g. 'Sunday mood, ask a question'" value={note} onChange={(event) => setNote(event.target.value)} />
                <button disabled={isLocked || !!busy} onClick={() => run("ai", async () => {
                  await save();
                  applySavedPublication(await api<Publication>(`/api/publications/${publication.id}/caption`, { json: { note } }));
                }, notifyError)}>{busy === "ai" ? "Writing…" : "✨ Write new"}</button>
              </div>
            </details>
            {busy === "ai" && <Working hint="usually 2-10 s" steps={[["Gemini is writing a new caption, hashtags and alt text", 30]]} />}
            <label>Caption <span className={"small " + (isCaptionOverLimit ? "error-text" : "muted")}>{fullCaptionText.length}/2200 with hashtags</span></label>
            <textarea rows={5} disabled={isLocked} value={publication.caption} onChange={(event) => patchPublication({ caption: event.target.value })} />
            <label>Hashtags <span className={"small " + (publication.hashtags.length > 30 ? "error-text" : publication.hashtags.length > 15 ? "warn-text" : "muted")}>{publication.hashtags.length}/30{publication.hashtags.length > 15 ? " · 5-10 focused ones work better" : ""}</span></label>
            <div className="chips">
              {publication.hashtags.map((tag) => (
                <span key={tag} className="chip">#{tag}{!isLocked && <button type="button" className="chip-x" aria-label={`Remove #${tag}`} onClick={() => patchPublication({ hashtags: publication.hashtags.filter((existingTag) => existingTag !== tag) })}>×</button>}</span>
              ))}
              {!isLocked && (
                <input placeholder="add, press Enter" value={tagText} onChange={(event) => setTagText(event.target.value)}
                  onKeyDown={(event) => event.key === "Enter" && addTags(tagText)} onBlur={() => tagText && addTags(tagText)} />
              )}
            </div>
            <label>Alt text <span className="muted small">for people who can't see the image</span></label>
            <input disabled={isLocked} value={publication.altText} onChange={(event) => patchPublication({ altText: event.target.value })} />
            <div className="row">
              <div className="col grow">
                <label>Collaborators <span className="muted small">up to 3 usernames</span></label>
                <input disabled={isLocked} value={publication.collaborators.join(", ")} placeholder="username1, username2"
                  onChange={(event) => patchPublication({ collaborators: event.target.value.split(/[\s,]+/).filter(Boolean) })} />
              </div>
              <div className="col grow">
                <label>Location ID <span className="muted small">optional, Facebook place id</span></label>
                <input disabled={isLocked} value={publication.locationId ?? ""} onChange={(event) => patchPublication({ locationId: event.target.value || null })} />
              </div>
            </div>
            <label>Post to</label>
            <div className="row">
              {PLATFORMS.map(([platformId, label]) => (
                <label key={platformId} className="check">
                  <input type="checkbox" disabled={isLocked} checked={publication.platforms.includes(platformId)}
                    onChange={(event) => patchPublication({ platforms: event.target.checked ? [...publication.platforms, platformId] : publication.platforms.filter((existingPlatform) => existingPlatform !== platformId) })} />
                  {label}
                </label>
              ))}
            </div>
            <label>When</label>
            <div className="row">
              {(["now", "schedule", "manual"] as PublishMode[]).map((publishMode) => (
                <label key={publishMode} className={"check " + (publishMode !== "manual" && !autoPublish ? "disabled" : "")}>
                  <input type="radio" name="mode" disabled={isLocked || (publishMode !== "manual" && !autoPublish)} checked={mode === publishMode} onChange={() => setMode(publishMode)} />
                  {publishMode === "now" ? "Post now" : publishMode === "schedule" ? "Schedule" : "Manual (I post it myself)"}
                </label>
              ))}
              {mode === "schedule" && <input type="datetime-local" disabled={isLocked} min={toLocalInput(Date.now() + 60_000)} value={when} onChange={(event) => setWhen(event.target.value)} />}
            </div>
            {mode === "schedule" && bestHours.length > 0 && (
              <div className="small muted">
                Best hours so far (by reach):{" "}
                {bestHours.map((hour) => (
                  <button key={hour} type="button" className="chip action" disabled={isLocked} onClick={() => {
                    const targetDate = new Date();
                    targetDate.setHours(hour, 0, 0, 0);
                    if (targetDate.getTime() < Date.now() + 60_000) targetDate.setDate(targetDate.getDate() + 1);
                    setWhen(toLocalInput(targetDate.getTime()));
                  }}>{String(hour).padStart(2, "0")}:00</button>
                ))}
              </div>
            )}
            {publication.status === PublicationStatus.FAILED && <div className="error">Last try failed: {publication.results.filter((result) => !result.ok).map((result) => `${result.platform}: ${result.error}`).join("; ")}</div>}
            <label>Checks before posting {isDirty && <span className="muted small">(of the last saved version)</span>}</label>
            {checks === null ? <p className="small muted">Checking…</p> : checks.length === 0 ? (
              <p className="small ok-text">✓ All good.</p>
            ) : (
              <ul className="checks">
                {checks.map((check) => <li key={check.text} className={check.level}>{check.level === "error" ? "✕" : "!"} {check.text}</li>)}
              </ul>
            )}
            {errors.length > 0 && mode !== "manual" && <p className="small muted">Errors block auto-posting. Manual posting is still possible.</p>}
            <label>Preview</label>
            <div className="phone">
              <div className="phone-head"><span className="avatar" /> <b>melitaceline.mt</b></div>
              {media.length ? <MediaThumbnail items={media} index={0} /> : <div className="expired">No media</div>}
              {publication.resultIds.length > 1 && <div className="dots">{publication.resultIds.map((resultId, index) => <span key={resultId} className={index === 0 ? "on" : ""} />)}</div>}
              <p className="phone-caption"><b>melitaceline.mt</b> {fullCaptionText ? (fullCaptionText.length > 125 ? fullCaptionText.slice(0, 125) + "… more" : fullCaptionText) : <span className="muted">(empty caption)</span>}</p>
            </div>
          </div>
        </div>
        <footer className="bar">
          {!isLocked && <button className="danger quiet" disabled={!!busy} onClick={() => {
            if (!confirm("Discard this post and return its images to Studio?")) return;
            run("del", async () => {
              await api(`/api/publications/${publication.id}`, { method: "DELETE" });
              onClose(true);
              notify("Returned images to Studio");
            }, notifyError);
          }}>Discard post</button>}
          <div className="grow" />
          {isLocked ? (
            <button onClick={() => run("unschedule", async () => {
              applySavedPublication(await api<Publication>(`/api/publications/${publication.id}/unschedule`, { method: "POST" }));
            }, notifyError)}>Cancel schedule (back to draft)</button>
          ) : mode === "manual" ? (
            <>
              <button onClick={() => copy(fullCaptionText).then(() => notify("Caption copied"))}>Copy caption</button>
              {publication.resultIds.map((resultId, index) => fileOf(resultId) && <a key={resultId} className="button" href={mediaUrl(fileOf(resultId)!)} download={`post-${index + 1}`}>{isVideoFile(fileOf(resultId)!) ? "Video" : "Image"} {index + 1}</a>)}
              <input placeholder="Instagram post link (for insights)" value={permalink} onChange={(event) => setPermalink(event.target.value)} />
              <button disabled={!!busy} onClick={() => run("save", async () => { await save(); notify("Saved"); }, notifyError)}>Save draft</button>
              <button className="primary" disabled={!!busy} onClick={() => run("posted", async () => {
                await save();
                await api(`/api/publications/${publication.id}/posted`, { json: { permalink } });
                notify("Marked as posted (see Posts → Published)");
                onClose(true);
              }, notifyError)}>Mark as posted</button>
            </>
          ) : (
            <>
              <button disabled={!!busy} onClick={() => run("save", async () => { await save(); notify("Saved"); }, notifyError)}>Save draft</button>
              <button className="primary" disabled={!!busy || (isDirty ? false : errors.length > 0)} title={errors.length ? "Fix the errors above first" : undefined} onClick={() => run("submit", async () => {
                await save();
                const submitted = await api<Publication>(`/api/publications/${publication.id}/submit`, {
                  json: { mode, scheduledAt: mode === "schedule" ? new Date(when).getTime() : undefined },
                });
                notify(submitted.status === PublicationStatus.PUBLISHED ? "POSTED!" : submitted.status === PublicationStatus.SCHEDULED ? "SCHEDULED" : `Status: ${submitted.status.toUpperCase()}`, submitted.status === PublicationStatus.FAILED ? "error" : "ok");
                if (submitted.status === PublicationStatus.FAILED) applySavedPublication(submitted);
                else onClose(true);
              }, notifyError)}>{busy === "submit" ? "Working…" : mode === "now" ? "Post now" : "Schedule"}</button>
            </>
          )}
        </footer>
    </Modal>
  );
}

const editableOf = (publication: Publication) => JSON.stringify(EDITABLE.map((fieldKey) => publication[fieldKey]));
