import "./publishing.css";
import { PublicationFormat } from "@/shared/lib/publication-format";
import { PublicationStatus } from "@/shared/lib/publication-status";
import { useEffect, useState } from "react";
import { api, mediaUrl } from "@/shared/api/api";
import type { FlowResult } from "@/features/studio";
import { fullCaption, type Check, type Platform, type Publication, type PublishMode } from "./api";
import { Modal, ResultMedia, Working, copy, useBusy } from "@/shared/components/components";
import { isVideoFile } from "@/shared/lib/media-item";
import type { Notify } from "@/shared/types/tab";

const PLATFORMS: [Platform, string][] = [["instagram", "Instagram"], ["facebook", "Facebook Page"]];

const EDITABLE = ["resultIds", "format", "caption", "hashtags", "altText", "locationId", "collaborators", "platforms"] as const;

function toLocalInput(ms: number) {
  const d = new Date(ms - new Date(ms).getTimezoneOffset() * 60_000);
  return d.toISOString().slice(0, 16);
}

/** The post editor: images, caption, hashtags, alt text, collaborators, platforms and when to post. */
export function PostModal({ pub, results, ready, autoPublish, notify, onClose, bestHours }: {
  pub: Publication; results: FlowResult[]; ready: FlowResult[]; autoPublish: boolean; notify: Notify;
  onClose: (changed: boolean) => void; bestHours: number[];
}) {
  const [p, setPState] = useState(pub);
  const [savedKey, setSavedKey] = useState(editableOf(pub)); // what the server has
  const [checks, setChecks] = useState<Check[] | null>(null);
  const loadChecks = () => api<Check[]>(`/api/publications/${pub.id}/check`).then(setChecks).catch(() => setChecks(null));
  useEffect(() => {
    loadChecks();
  }, []);
  /** Every answer from the server is the saved state. */
  const setP = (x: Publication) => {
    setPState(x);
    setSavedKey(editableOf(x));
    loadChecks();
  };
  const dirty = editableOf(p) !== savedKey;
  const [tagText, setTagText] = useState("");
  const [note, setNote] = useState("");
  const [mode, setMode] = useState<PublishMode>(pub.status === PublicationStatus.SCHEDULED ? "schedule" : autoPublish ? "now" : "manual");
  const [when, setWhen] = useState(toLocalInput(pub.scheduledAt ?? Date.now() + 3_600_000));
  const [permalink, setPermalink] = useState("");
  const [busy, run] = useBusy();
  const locked = !["draft", "failed"].includes(p.status);
  const fileOf = (id: string) => results.find((r) => r.id === id)?.file;
  const full = fullCaption(p);

  const patch = (x: Partial<Publication>) => setPState({ ...p, ...x });
  const save = async () =>
    setP(await api<Publication>(`/api/publications/${p.id}`, {
      method: "PATCH",
      json: { resultIds: p.resultIds, format: p.format ?? null, caption: p.caption, hashtags: p.hashtags, altText: p.altText, locationId: p.locationId || null,
        collaborators: p.collaborators, platforms: p.platforms },
    }));
  /** Closing never loses edits: they are saved first. If saving fails, the editor stays open. */
  const close = () => {
    if (busy) return;
    if (locked || !dirty) return onClose(true);
    run("close", async () => {
      await save();
      notify("Draft saved");
      onClose(true);
    }, (m) => {
      if (confirm(`Could not save: ${m}\n\nClose anyway and lose the changes?`)) onClose(true);
    });
  };
  const err = (m: string) => notify(m, "error");
  const move = (i: number, d: number) => {
    const ids = [...p.resultIds];
    const a = ids[i];
    const b = ids[i + d];
    if (a === undefined || b === undefined) return;
    ids[i] = b;
    ids[i + d] = a;
    patch({ resultIds: ids });
  };
  const addTags = (text: string) => {
    const tags = text.split(/[\s,]+/).map((t) => t.replace(/^#/, "").toLowerCase()).filter(Boolean);
    patch({ hashtags: [...new Set([...p.hashtags, ...tags])] });
    setTagText("");
  };

  const over = full.length > 2200;
  const errors = checks?.filter((c) => c.level === "error") ?? [];
  const first = p.resultIds[0] && fileOf(p.resultIds[0]);
  return (
    <Modal title="Post editor" onClose={close}>
        <header className="bar">
          <h2>{locked ? "Scheduled post" : "Post editor"}</h2>
          {dirty && !locked && <span className="small muted">unsaved changes (saved when you close)</span>}
          <div className="grow" />
          <button className="close" onClick={close} aria-label="Close and save">✕</button>
        </header>
        <div className="modal-body">
          <div className="col images">
            <label htmlFor="publication-format">Post format</label>
            <select id="publication-format" disabled={locked} value={p.format ?? ""}
              onChange={(event) => patch({ format: (event.currentTarget.value || undefined) as PublicationFormat | undefined })}>
              <option value="">Automatic</option>
              <option value={PublicationFormat.PHOTO}>Photo</option>
              <option value={PublicationFormat.REEL}>Reel</option>
              <option value={PublicationFormat.STORY}>Story</option>
              <option value={PublicationFormat.CAROUSEL}>Carousel</option>
            </select>
            <label>Media ({p.resultIds.length}/10)</label>
            {p.resultIds.map((id, i) => (
              <div key={id} className="img-row">
                {fileOf(id) && <ResultMedia file={fileOf(id)!} />}
                {!locked && (
                  <div className="col">
                    <button disabled={i === 0} onClick={() => move(i, -1)}>↑</button>
                    <button disabled={i === p.resultIds.length - 1} onClick={() => move(i, 1)}>↓</button>
                    <button disabled={p.resultIds.length === 1} onClick={() => patch({ resultIds: p.resultIds.filter((x) => x !== id) })}>✕</button>
                  </div>
                )}
              </div>
            ))}
            {!locked && ready.filter((r) => !p.resultIds.includes(r.id)).length > 0 && p.resultIds.length < 10 && (
              <select value="" onChange={(e) => e.target.value && patch({ resultIds: [...p.resultIds, e.target.value] })}>
                <option value="">+ Add image…</option>
                {ready.filter((r) => !p.resultIds.includes(r.id)).map((r, i) => <option key={r.id} value={r.id}>{isVideoFile(r.file) ? "Video" : "Image"} {i + 1}</option>)}
              </select>
            )}
          </div>
          <div className="col grow">
            <div className="row">
              <span className="muted small">Fill from:</span>
              <button disabled={locked || !!busy} title="Written together with the Flow prompt. No AI call." onClick={() => run("draft", async () => {
                await save();
                setP(await api<Publication>(`/api/publications/${p.id}/fill/draft`, { method: "POST" }));
              }, err)}>AI draft</button>
              <button disabled={locked || !!busy} title="The trend post's own caption and hashtags. No AI call." onClick={() => run("orig", async () => {
                await save();
                setP(await api<Publication>(`/api/publications/${p.id}/fill/original`, { method: "POST" }));
              }, err)}>Original post</button>
            </div>
            <details>
              <summary className="small muted">New AI caption (uses 1 Gemini call)</summary>
              <div className="row">
                <input className="grow" disabled={locked} placeholder="Note for the AI (optional), e.g. 'Sunday mood, ask a question'" value={note} onChange={(e) => setNote(e.target.value)} />
                <button disabled={locked || !!busy} onClick={() => run("ai", async () => {
                  await save();
                  setP(await api<Publication>(`/api/publications/${p.id}/caption`, { json: { note } }));
                }, err)}>{busy === "ai" ? "Writing…" : "✨ Write new"}</button>
              </div>
            </details>
            {busy === "ai" && <Working hint="usually 2-10 s" steps={[["Gemini is writing a new caption, hashtags and alt text", 30]]} />}
            <label>Caption <span className={"small " + (over ? "error-text" : "muted")}>{full.length}/2200 with hashtags</span></label>
            <textarea rows={5} disabled={locked} value={p.caption} onChange={(e) => patch({ caption: e.target.value })} />
            <label>Hashtags <span className={"small " + (p.hashtags.length > 30 ? "error-text" : p.hashtags.length > 15 ? "warn-text" : "muted")}>{p.hashtags.length}/30{p.hashtags.length > 15 ? " · 5-10 focused ones work better" : ""}</span></label>
            <div className="chips">
              {p.hashtags.map((h) => (
                <span key={h} className="chip">#{h}{!locked && <button type="button" className="chip-x" aria-label={`Remove #${h}`} onClick={() => patch({ hashtags: p.hashtags.filter((x) => x !== h) })}>×</button>}</span>
              ))}
              {!locked && (
                <input placeholder="add, press Enter" value={tagText} onChange={(e) => setTagText(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && addTags(tagText)} onBlur={() => tagText && addTags(tagText)} />
              )}
            </div>
            <label>Alt text <span className="muted small">for people who can't see the image</span></label>
            <input disabled={locked} value={p.altText} onChange={(e) => patch({ altText: e.target.value })} />
            <div className="row">
              <div className="col grow">
                <label>Collaborators <span className="muted small">up to 3 usernames</span></label>
                <input disabled={locked} value={p.collaborators.join(", ")} placeholder="username1, username2"
                  onChange={(e) => patch({ collaborators: e.target.value.split(/[\s,]+/).filter(Boolean) })} />
              </div>
              <div className="col grow">
                <label>Location ID <span className="muted small">optional, Facebook place id</span></label>
                <input disabled={locked} value={p.locationId ?? ""} onChange={(e) => patch({ locationId: e.target.value || null })} />
              </div>
            </div>
            <label>Post to</label>
            <div className="row">
              {PLATFORMS.map(([id, label]) => (
                <label key={id} className="check">
                  <input type="checkbox" disabled={locked} checked={p.platforms.includes(id)}
                    onChange={(e) => patch({ platforms: e.target.checked ? [...p.platforms, id] : p.platforms.filter((x) => x !== id) })} />
                  {label}
                </label>
              ))}
            </div>
            <label>When</label>
            <div className="row">
              {(["now", "schedule", "manual"] as PublishMode[]).map((m) => (
                <label key={m} className={"check " + (m !== "manual" && !autoPublish ? "disabled" : "")}>
                  <input type="radio" name="mode" disabled={locked || (m !== "manual" && !autoPublish)} checked={mode === m} onChange={() => setMode(m)} />
                  {m === "now" ? "Post now" : m === "schedule" ? "Schedule" : "Manual (I post it myself)"}
                </label>
              ))}
              {mode === "schedule" && <input type="datetime-local" disabled={locked} min={toLocalInput(Date.now() + 60_000)} value={when} onChange={(e) => setWhen(e.target.value)} />}
            </div>
            {mode === "schedule" && bestHours.length > 0 && (
              <div className="small muted">
                Best hours so far (by reach):{" "}
                {bestHours.map((h) => (
                  <button key={h} type="button" className="chip action" disabled={locked} onClick={() => {
                    const d = new Date();
                    d.setHours(h, 0, 0, 0);
                    if (d.getTime() < Date.now() + 60_000) d.setDate(d.getDate() + 1);
                    setWhen(toLocalInput(d.getTime()));
                  }}>{String(h).padStart(2, "0")}:00</button>
                ))}
              </div>
            )}
            {p.status === PublicationStatus.FAILED && <div className="error">Last try failed: {p.results.filter((r) => !r.ok).map((r) => `${r.platform}: ${r.error}`).join("; ")}</div>}
            <label>Checks before posting {dirty && <span className="muted small">(of the last saved version)</span>}</label>
            {checks === null ? <p className="small muted">Checking…</p> : checks.length === 0 ? (
              <p className="small ok-text">✓ All good.</p>
            ) : (
              <ul className="checks">
                {checks.map((c) => <li key={c.text} className={c.level}>{c.level === "error" ? "✕" : "!"} {c.text}</li>)}
              </ul>
            )}
            {errors.length > 0 && mode !== "manual" && <p className="small muted">Errors block auto-posting. Manual posting is still possible.</p>}
            <label>Preview</label>
            <div className="phone">
              <div className="phone-head"><span className="avatar" /> <b>melitaceline.mt</b></div>
              {first ? <ResultMedia file={first} alt="First image" /> : <div className="expired">No image</div>}
              {p.resultIds.length > 1 && <div className="dots">{p.resultIds.map((id, i) => <span key={id} className={i === 0 ? "on" : ""} />)}</div>}
              <p className="phone-caption"><b>melitaceline.mt</b> {full ? (full.length > 125 ? full.slice(0, 125) + "… more" : full) : <span className="muted">(empty caption)</span>}</p>
            </div>
          </div>
        </div>
        <footer className="bar">
          {!locked && <button className="danger quiet" disabled={!!busy} onClick={() => {
            if (!confirm("Discard this post and return its images to Studio?")) return;
            run("del", async () => {
              await api(`/api/publications/${p.id}`, { method: "DELETE" });
              onClose(true);
              notify("Returned images to Studio");
            }, err);
          }}>Discard post</button>}
          <div className="grow" />
          {locked ? (
            <button onClick={() => run("unschedule", async () => {
              setP(await api<Publication>(`/api/publications/${p.id}/unschedule`, { method: "POST" }));
            }, err)}>Cancel schedule (back to draft)</button>
          ) : mode === "manual" ? (
            <>
              <button onClick={() => copy(full).then(() => notify("Caption copied"))}>Copy caption</button>
              {p.resultIds.map((id, i) => fileOf(id) && <a key={id} className="button" href={mediaUrl(fileOf(id)!)} download={`post-${i + 1}`}>{isVideoFile(fileOf(id)!) ? "Video" : "Image"} {i + 1}</a>)}
              <input placeholder="Instagram post link (for insights)" value={permalink} onChange={(e) => setPermalink(e.target.value)} />
              <button disabled={!!busy} onClick={() => run("save", async () => { await save(); notify("Saved"); }, err)}>Save draft</button>
              <button className="primary" disabled={!!busy} onClick={() => run("posted", async () => {
                await save();
                await api(`/api/publications/${p.id}/posted`, { json: { permalink } });
                notify("Marked as posted (see Posts → Published)");
                onClose(true);
              }, err)}>Mark as posted</button>
            </>
          ) : (
            <>
              <button disabled={!!busy} onClick={() => run("save", async () => { await save(); notify("Saved"); }, err)}>Save draft</button>
              <button className="primary" disabled={!!busy || (dirty ? false : errors.length > 0)} title={errors.length ? "Fix the errors above first" : undefined} onClick={() => run("submit", async () => {
                await save();
                const r = await api<Publication>(`/api/publications/${p.id}/submit`, {
                  json: { mode, scheduledAt: mode === "schedule" ? new Date(when).getTime() : undefined },
                });
                notify(r.status === PublicationStatus.PUBLISHED ? "POSTED!" : r.status === PublicationStatus.SCHEDULED ? "SCHEDULED" : `Status: ${r.status.toUpperCase()}`, r.status === PublicationStatus.FAILED ? "error" : "ok");
                if (r.status === PublicationStatus.FAILED) setP(r);
                else onClose(true);
              }, err)}>{busy === "submit" ? "Working…" : mode === "now" ? "Post now" : "Schedule"}</button>
            </>
          )}
        </footer>
    </Modal>
  );
}

const editableOf = (p: Publication) => JSON.stringify(EDITABLE.map((k) => p[k]));
