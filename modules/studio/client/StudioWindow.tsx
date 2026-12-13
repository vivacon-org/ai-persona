import { ResultStatus } from "../domain/valueobject/result-status";
import { useEffect, useState } from "react";
import {
  api, mediaUrl, prepareUpload, typing as isTyping, type CandidateView, type FlowResult, type MetricsRow, type Publication,
} from "../../../client/api";
import { extractVideoFrames } from "../../../client/video-frames";
import { IgImage, Modal, ResultMedia, Working, copy, useBusy } from "../../../client/components";
import { Compare, DropZone, ResultButtons, shapeOk } from "../../../client/flow";
import { type Stage } from "../../../client/stage";
import type { Notify, Tab } from "../../../client/App";
import { FLOW_URL } from "./Candidates";
import { Steps } from "./Steps";
import type { Step } from "./Steps";
import { stepOf } from "./Steps";
import { PostModal } from "../../publishing/client";
import { bestHoursOf } from "../../../client/insights";

/** One post idea in a large window: reference on the left, the chosen step on the right. */
export function StudioWindow({ c, stage, inPost, notify, go, autoPublish, watermarkEnabled, position, onPrev, onNext, onClose, onChanged }: {
  c: CandidateView; stage: Stage; inPost: Set<string>; notify: Notify; go: (t: Tab) => void; autoPublish: boolean; watermarkEnabled: boolean; position: string;
  onPrev: (() => void) | null; onNext: (() => void) | null; onClose: () => void; onChanged: () => Promise<void>;
}) {
  const [step, setStep] = useState<Step>(stepOf(stage));
  const [busy, run] = useBusy();
  const [note, setNote] = useState("");
  const [review, setReview] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ pub: Publication; results: FlowResult[]; bestHours: number[] } | null>(null);
  const idea = c.ideas[c.mediaIndex] ?? null;
  // A Reel gets a video prompt (older ideas have no kind: they were written as image prompts)
  const isVideo = idea ? idea.kind === "video" : c.media[c.mediaIndex]?.type === "VIDEO";
  const [prompt, setPrompt] = useState(idea?.prompt ?? "");
  useEffect(() => setPrompt(idea?.prompt ?? ""), [idea?.prompt, c.mediaIndex]);
  const err = (m: string) => notify(m, "error");
  const working = busy === "prompt";
  const n = c.media.length;
  const good = c.results.filter((r) => r.status === ResultStatus.GOOD);
  const goodFree = good.filter((r) => !inPost.has(r.id));

  // J / K: previous / next post idea (not while typing or while another window is on top).
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (isTyping(e) || document.querySelectorAll(".modal").length > 1 || e.metaKey || e.ctrlKey) return;
      const k = e.key.toLowerCase();
      if (k === "j" && onNext) onNext();
      else if (k === "k" && onPrev) onPrev();
      else if (k === "1" || k === "2" || k === "3") setStep(Number(k) as Step);
      else return;
      e.preventDefault();
    };
    addEventListener("keydown", key);
    return () => removeEventListener("keydown", key);
  }, [onNext, onPrev]);

  const patch = (body: { mediaIndex?: number; prompt?: string }) =>
    run("patch", async () => {
      await api(`/api/candidates/${c.id}`, { method: "PATCH", json: body });
      await onChanged();
    }, err);
  const writePrompt = () => {
    if (idea && !confirm(`Replace the prompt for image ${c.mediaIndex + 1}${prompt !== idea.prompt ? " (your edits are lost)" : ""}? Uses 1 Gemini call.`)) return;
    run("prompt", async () => {
      let frameCount = 0;
      let durationSec = 0;
      const refItem = c.media[c.mediaIndex];
      if (isVideo && refItem?.url) {
        try {
          const extracted = await extractVideoFrames(refItem.url, 5);
          durationSec = extracted.durationSec;
          // Upload each frame as raw JPEG bytes (same pattern as Flow results, no multipart overhead).
          await Promise.all(extracted.frames.map((blob, i) =>
            api(`/api/candidates/${c.id}/frames?mediaIndex=${c.mediaIndex}&frame=${i}`, {
              method: "POST", body: blob, headers: { "Content-Type": "image/jpeg" },
            })));
          frameCount = extracted.frames.length;
        } catch {
          frameCount = 0; // CORS or codec issue: server falls back to the Reel's cover image
        }
      }
      await api(`/api/candidates/${c.id}/prompt`, { json: { note, frameCount, durationSec } });
      await onChanged();
      notify("Prompt and caption ready");
    }, (m) => {
      err(m);
      onChanged();
    });
  };
  const discard = () => {
    if (!confirm("Discard this post idea and return the Instagram post to Trends?")) return;
    run("discard", async () => {
      await api(`/api/candidates/${c.id}/discard`, { method: "POST" });
      onClose();
      await onChanged();
      notify("Returned to Trends");
    }, err);
  };
  const upload = (files: FileList | File[]) =>
    run("upload", async () => {
      // One request per file, raw bytes, in parallel: the server stores them without parsing a form.
      const sent = await Promise.allSettled(Array.from(files).map(async (f) => {
        const j = await prepareUpload(f); // JPEG for images; videos as they are; refuses over 25 MB
        await api<FlowResult>(`/api/candidates/${c.id}/results?w=${j.width}&h=${j.height}`, {
          method: "POST", body: j.file, headers: { "Content-Type": j.file.type || "image/jpeg" },
        });
      }));
      const failed = sent.filter((s): s is PromiseRejectedResult => s.status === "rejected");
      await onChanged();
      if (failed.length) throw new Error(`${failed.length} of ${sent.length} file(s) failed: ${(failed[0].reason as Error).message}`);
      notify("Added (images saved as JPEG)");
    }, err);

  // Ctrl+V paste images directly in Step 2 (e.g. Copy image from Google Flow).
  useEffect(() => {
    if (step !== 2) return;
    const onPaste = (e: ClipboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
      if (document.querySelectorAll(".modal").length > 1 || busy) return;
      const files = Array.from(e.clipboardData?.items ?? [])
        .filter((it) => it.kind === "file" && it.type.startsWith("image/"))
        .map((it) => it.getAsFile())
        .filter((f): f is File => Boolean(f));
      if (!files.length) return;
      e.preventDefault();
      upload(files);
    };
    addEventListener("paste", onPaste);
    return () => removeEventListener("paste", onPaste);
  }, [step, busy, c.id]);

  const copyAndOpenFlow = async () => {
    try {
      await copy(prompt);
      notify("Prompt copied — paste it in Google Flow, then drop or Ctrl+V the results here");
    } catch {
      notify("Opened Google Flow — copy the prompt manually if needed");
    }
    window.open(FLOW_URL, "_blank", "noopener,noreferrer");
    setStep(2);
  };

  const sendToWatermark = (r: FlowResult) =>
    run("wm:" + r.id, async () => {
      const res = await fetch(mediaUrl(r.file));
      if (!res.ok) throw new Error("Could not read Flow image");
      const bytes = await res.arrayBuffer();
      const name = r.file.split("/").pop() || "flow-result.jpg";
      const up = await fetch("/api/watermark/upload", {
        method: "POST",
        headers: { "X-File-Name": encodeURIComponent(name), "Content-Type": "application/octet-stream" },
        body: bytes,
      });
      if (!up.ok) {
        const body = (await up.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error ?? "Could not send image to Watermark");
      }
      onClose();
      go("watermark");
      notify("Loaded into Watermark — choose a model and click Remove watermark");
    }, err);
  const setStatus = (rid: string, s: string) =>
    run(rid, async () => {
      await api(`/api/results/${rid}/${s}`, { method: "POST" });
      await onChanged();
      if (s === ResultStatus.DISCARDED) notify("Image discarded", "ok", { label: "Undo", run: () => setStatus(rid, ResultStatus.PENDING) });
    }, err);
  const removeResult = (rid: string) => {
    if (!confirm("Permanently delete this file?")) return;
    run(rid, async () => {
      await api(`/api/results/${rid}`, { method: "DELETE" });
      await onChanged();
      notify("File deleted");
    }, err);
  };
  const newPost = () =>
    run("post", async () => {
      const ids = goodFree.map((r) => r.id).slice(0, 10);
      const [pub, results, all, metrics] = await Promise.all([
        api<Publication>("/api/publications", { json: { resultIds: ids } }),
        api<FlowResult[]>("/api/results"), api<Publication[]>("/api/publications"), api<MetricsRow[]>("/api/insights"),
      ]);
      setEditing({ pub, results: results.filter((r) => r.status === ResultStatus.GOOD), bestHours: bestHoursOf(all, metrics) });
    }, err);

  return (
    <Modal title="Post idea" onClose={onClose} wide>
      <header className="bar studio-head">
        <button disabled={!onPrev} onClick={onPrev ?? undefined} aria-label="Previous post idea" title="Previous (K)">‹</button>
        <span className="small muted">{position}</span>
        <button disabled={!onNext} onClick={onNext ?? undefined} aria-label="Next post idea" title="Next (J)">›</button>
        <Steps stage={stage} current={step} onStep={setStep} />
        <div className="grow" />
        <span className="small muted keys">Keys: 1 2 3 steps · J/K next/previous · Esc close</span>
        <button className="danger quiet" disabled={!!busy || stage === "posted"}
          title={stage === "posted" ? "In a post — discard the post in Posts first" : "Discard and return to Trends"}
          onClick={discard}>Discard</button>
        <button className="close" onClick={onClose} aria-label="Close">✕</button>
      </header>
      <div className="studio-body">
        <aside className="thumbs">
          {c.media[c.mediaIndex]?.type === "VIDEO" && c.media[c.mediaIndex]?.url ? (
            <video className="big" src={c.media[c.mediaIndex].url ?? undefined} poster={c.media[c.mediaIndex].thumbnailUrl ?? undefined} controls muted playsInline preload="metadata" />
          ) : (
            <IgImage className="big" item={c.media[c.mediaIndex]} title={`Reference: image ${c.mediaIndex + 1}`} />
          )}
          {n > 1 && (
            <>
              <div className="strip">
                {c.media.map((m, i) => (
                  <button key={i} type="button" className={"thumb" + (i === c.mediaIndex ? " selected" : "")} disabled={!!busy}
                    aria-label={`Image ${i + 1}${c.ideas[i] ? ", has a prompt" : ""}`} aria-pressed={i === c.mediaIndex}
                    onClick={() => i !== c.mediaIndex && patch({ mediaIndex: i })}>
                    <IgImage item={m} title={c.ideas[i] ? "Has a prompt" : "No prompt yet"} />
                    {c.ideas[i] && <span className="tick">✓</span>}
                  </button>
                ))}
              </div>
              <div className="small muted">Image {c.mediaIndex + 1}/{n}. Each image keeps its own prompt; new Flow images count as made from this one.</div>
            </>
          )}
          <div className="small muted">
            {c.post?.username ? "@" + c.post.username + " · " : ""}
            {c.post && <a href={c.post.permalink} target="_blank" rel="noreferrer">original post</a>}
          </div>
        </aside>
        <div className="studio-step col grow">
          {c.error && !working && <div className="error">{c.error}</div>}

          {step === 1 && (
            <>
              <h2>① {isVideo ? "Video prompt" : "Prompt"} for {isVideo ? "video" : "image"} {c.mediaIndex + 1}</h2>
              {isVideo && (
                <p className="small muted">
                  This reference is a Reel, so the prompt asks for a short vertical video (about 10 s, 9:16, one shot).
                  In Google Flow, make a video, not an image, then drop the MP4 here (25 MB at most). Videos are posted by hand for now.
                </p>
              )}
              {working ? (
                <Working hint="usually 2-10 s" steps={[[isVideo ? "Sampling 5 frames from the Reel" : `Getting image ${c.mediaIndex + 1} from Instagram`, 2.5], ["Gemini is writing the prompt and the caption", 30]]} />
              ) : idea ? (
                <>
                  <textarea rows={12} value={prompt} aria-label={isVideo ? "Flow video prompt" : "Flow prompt"} onChange={(e) => setPrompt(e.target.value)}
                    onBlur={() => prompt !== idea.prompt && patch({ prompt })} />
                  <div className="row">
                    <button className="primary" onClick={() => void copyAndOpenFlow()}>Copy &amp; Open Flow ↗</button>
                    <button onClick={() => copy(prompt).then(() => notify(isVideo ? "Video prompt copied" : "Prompt copied"))}>Copy prompt</button>
                    <div className="grow" />
                    <button onClick={() => setStep(2)}>Next: Flow images →</button>
                  </div>
                  {idea.draft && (
                    <details>
                      <summary className="small muted">Post draft (same AI call, used when you post)</summary>
                      <p className="small">{idea.draft.caption}</p>
                      <p className="small muted">{idea.draft.hashtags.map((h) => "#" + h).join(" ")}</p>
                    </details>
                  )}
                </>
              ) : (
                <p className="muted">No prompt for image {c.mediaIndex + 1} yet.{n > 1 ? " Choose another image on the left, or write one for this image." : ""}</p>
              )}
              <div className="row">
                <input className="grow" disabled={working} placeholder="Optional note for the AI, e.g. 'make it a beach'" value={note} onChange={(e) => setNote(e.target.value)} />
                <button className={idea ? "" : "primary"} disabled={!!busy} onClick={writePrompt}>
                  {idea ? "Rewrite prompt" : n > 1 ? `Write prompt for image ${c.mediaIndex + 1}` : "Write prompt"}
                </button>
              </div>
            </>
          )}

          {step === 2 && (
            <>
              <div className="row">
                <h2 style={{ margin: 0 }}>② Flow images</h2>
                <span className="grow" />
                {idea && (
                  <button type="button" onClick={() => copy(prompt).then(() => notify("Prompt copied"))}>Copy prompt</button>
                )}
                <a className="button" href={FLOW_URL} target="_blank" rel="noreferrer">Open Google Flow ↗</a>
              </div>
              {!idea && <p className="small muted">Tip: write the prompt first (step 1). You can still drop or paste images.</p>}
              <DropZone busy={busy === "upload"} onFiles={upload} />
              {c.results.length > 0 ? (
                <>
                  <p className="small muted">Click an image to see it next to the reference (keys G good · D discard · U undo).</p>
                  <div className="results">
                    {c.results.map((r) => (
                      <figure key={r.id} className={"result " + r.status}>
                        <button type="button" className="img-button" onClick={() => setReview(r.id)} aria-label="Compare with the reference">
                          <ResultMedia file={r.file} alt="Flow result" />
                        </button>
                        {r.mediaIndex !== null && n > 1 && <span className="from">from image {r.mediaIndex + 1}</span>}
                        {!shapeOk(r) && <span className="shape" title="Instagram needs 4:5 to 1.91:1">{r.width}×{r.height}</span>}
                        {inPost.has(r.id) && <span className="from in-post status-label">in a post</span>}
                        <figcaption className="col" style={{ gap: 6 }}>
                          <div className="row"><ResultButtons r={r} busy={busy === r.id} inPost={inPost.has(r.id)} onStatus={(s) => setStatus(r.id, s)} onRemove={() => removeResult(r.id)} /></div>
                          {watermarkEnabled && (
                            <button type="button" disabled={!!busy} onClick={() => sendToWatermark(r)}>
                              {busy === "wm:" + r.id ? "Sending…" : "Clean watermark →"}
                            </button>
                          )}
                        </figcaption>
                      </figure>
                    ))}
                  </div>
                </>
              ) : null}
              {good.length > 0 && <div className="row"><div className="grow" /><button className="primary" onClick={() => setStep(3)}>Next: Post →</button></div>}
            </>
          )}

          {step === 3 && (
            <>
              <h2>③ Post</h2>
              {good.length === 0 ? (
                <p className="muted">No approved image yet. Approve Flow images in step 2.</p>
              ) : (
                <>
                  <div className="results">
                    {good.map((r) => (
                      <figure key={r.id} className="result good">
                        <ResultMedia file={r.file} alt="Good Flow result" />
                        {inPost.has(r.id) && <span className="from in-post status-label">in a post</span>}
                      </figure>
                    ))}
                  </div>
                  {goodFree.length ? (
                    <div className="row">
                      <button className="primary" disabled={!!busy} onClick={newPost}>
                        {busy === "post" ? "Opening…" : `New post with ${goodFree.length} image${goodFree.length > 1 ? "s (carousel)" : ""}`}
                      </button>
                      <span className="small muted">Caption and hashtags come from the AI draft. To mix images of several post ideas, use + New post in Posts.</span>
                    </div>
                  ) : (
                    <p className="small muted">All good images are in a post. See Posts.</p>
                  )}
                </>
              )}
            </>
          )}
        </div>
      </div>
      {review && <Compare c={c} rid={review} busy={!!busy} onMove={setReview} onClose={() => setReview(null)} onStatus={setStatus} />}
      {editing && (
        <PostModal pub={editing.pub} results={editing.results} ready={editing.results.filter((r) => !inPost.has(r.id))}
          autoPublish={autoPublish} notify={notify} bestHours={editing.bestHours}
          onClose={async () => {
            setEditing(null);
            await onChanged();
          }} />
      )}
    </Modal>
  );
}
