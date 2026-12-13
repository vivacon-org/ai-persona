import { ResultStatus } from "@/shared/lib/result-status";
import { useEffect, useState } from "react";
import { api, mediaUrl, prepareUpload, typing as isTyping } from "@/shared/api/api";
import type { CandidateView, FlowResult } from "./api";
import { extractVideoFrames } from "@/shared/lib/video-frames";
import { IgImage, Modal, ResultMedia, Working, copy, useBusy } from "@/shared/components/components";
import { Compare, DropZone, ResultButtons, shapeOk } from "@/features/studio/flow";
import { type Stage } from "@/features/studio/stage";
import type { Notify, Tab } from "@/shared/types/tab";
import { FLOW_URL } from "./CandidatesTab";
import { Steps } from "./Steps";
import type { Step } from "./Steps";
import { stepOf } from "./Steps";
import { PostModal, bestHoursOf, type MetricsRow, type Publication } from "@/features/publishing";

/** One post idea in a large window: reference on the left, the chosen step on the right. */
export function StudioWindow({ c: candidate, stage, inPost, notify, go, autoPublish, watermarkEnabled, position, onPrev, onNext, onClose, onChanged }: {
  c: CandidateView; stage: Stage; inPost: Set<string>; notify: Notify; go: (tab: Tab) => void; autoPublish: boolean; watermarkEnabled: boolean; position: string;
  onPrev: (() => void) | null; onNext: (() => void) | null; onClose: () => void; onChanged: () => Promise<void>;
}) {
  const [step, setStep] = useState<Step>(stepOf(stage));
  const [busy, run] = useBusy();
  const [note, setNote] = useState("");
  const [review, setReview] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ publication: Publication; results: FlowResult[]; bestHours: number[] } | null>(null);
  const idea = candidate.ideas[candidate.mediaIndex] ?? null;
  // A Reel gets a video prompt (older ideas have no kind: they were written as image prompts)
  const isVideo = idea ? idea.kind === "video" : candidate.media[candidate.mediaIndex]?.type === "VIDEO";
  const [prompt, setPrompt] = useState(idea?.prompt ?? "");
  useEffect(() => setPrompt(idea?.prompt ?? ""), [idea?.prompt, candidate.mediaIndex]);
  const notifyError = (message: string) => notify(message, "error");
  const working = busy === "prompt";
  const mediaCount = candidate.media.length;
  const approvedResults = candidate.results.filter((result) => result.status === ResultStatus.GOOD);
  const unpostedApprovedResults = approvedResults.filter((result) => !inPost.has(result.id));

  // J / K: previous / next post idea (not while typing or while another window is on top).
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (isTyping(event) || document.querySelectorAll(".modal").length > 1 || event.metaKey || event.ctrlKey) return;
      const pressedKey = event.key.toLowerCase();
      if (pressedKey === "j" && onNext) onNext();
      else if (pressedKey === "k" && onPrev) onPrev();
      else if (pressedKey === "1" || pressedKey === "2" || pressedKey === "3") setStep(Number(pressedKey) as Step);
      else return;
      event.preventDefault();
    };
    addEventListener("keydown", handleKeyDown);
    return () => removeEventListener("keydown", handleKeyDown);
  }, [onNext, onPrev]);

  const patchCandidate = (body: { mediaIndex?: number; prompt?: string }) =>
    run("patch", async () => {
      await api(`/api/candidates/${candidate.id}`, { method: "PATCH", json: body });
      await onChanged();
    }, notifyError);
  const writePrompt = () => {
    if (idea && !confirm(`Replace the prompt for image ${candidate.mediaIndex + 1}${prompt !== idea.prompt ? " (your edits are lost)" : ""}? Uses 1 Gemini call.`)) return;
    run("prompt", async () => {
      let frameCount = 0;
      let durationSec = 0;
      const refItem = candidate.media[candidate.mediaIndex];
      if (isVideo && refItem?.url) {
        try {
          const extracted = await extractVideoFrames(refItem.url, 5);
          durationSec = extracted.durationSec;
          // Upload each frame as raw JPEG bytes (same pattern as Flow results, no multipart overhead).
          await Promise.all(extracted.frames.map((blob, frameIndex) =>
            api(`/api/candidates/${candidate.id}/frames?mediaIndex=${candidate.mediaIndex}&frame=${frameIndex}`, {
              method: "POST", body: blob, headers: { "Content-Type": "image/jpeg" },
            })));
          frameCount = extracted.frames.length;
        } catch {
          frameCount = 0; // CORS or codec issue: server falls back to the Reel's cover image
        }
      }
      await api(`/api/candidates/${candidate.id}/prompt`, { json: { note, frameCount, durationSec } });
      await onChanged();
      notify("Prompt and caption ready");
    }, (message) => {
      notifyError(message);
      onChanged();
    });
  };
  const discard = () => {
    if (!confirm("Discard this post idea and return the Instagram post to Trends?")) return;
    run("discard", async () => {
      await api(`/api/candidates/${candidate.id}/discard`, { method: "POST" });
      onClose();
      await onChanged();
      notify("Returned to Trends");
    }, notifyError);
  };
  const upload = (files: FileList | File[]) =>
    run("upload", async () => {
      // One request per file, raw bytes, in parallel: the server stores them without parsing a form.
      const uploadOutcomes = await Promise.allSettled(Array.from(files).map(async (file) => {
        const prepared = await prepareUpload(file); // JPEG for images; videos as they are; refuses over 25 MB
        await api<FlowResult>(`/api/candidates/${candidate.id}/results?w=${prepared.width}&h=${prepared.height}`, {
          method: "POST", body: prepared.file, headers: { "Content-Type": prepared.file.type || "image/jpeg" },
        });
      }));
      const failed = uploadOutcomes.filter((outcome): outcome is PromiseRejectedResult => outcome.status === "rejected");
      await onChanged();
      if (failed.length) throw new Error(`${failed.length} of ${uploadOutcomes.length} file(s) failed: ${(failed[0]!.reason as Error).message}`);
      notify("Added (images saved as JPEG)");
    }, notifyError);

  // Ctrl+V paste images directly in Step 2 (e.g. Copy image from Google Flow).
  useEffect(() => {
    if (step !== 2) return;
    const onPaste = (event: ClipboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable)) return;
      if (document.querySelectorAll(".modal").length > 1 || busy) return;
      const files = Array.from(event.clipboardData?.items ?? [])
        .filter((clipboardItem) => clipboardItem.kind === "file" && clipboardItem.type.startsWith("image/"))
        .map((clipboardItem) => clipboardItem.getAsFile())
        .filter((file): file is File => Boolean(file));
      if (!files.length) return;
      event.preventDefault();
      upload(files);
    };
    addEventListener("paste", onPaste);
    return () => removeEventListener("paste", onPaste);
  }, [step, busy, candidate.id]);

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

  const sendToWatermark = (result: FlowResult) =>
    run("wm:" + result.id, async () => {
      const mediaResponse = await fetch(mediaUrl(result.file));
      if (!mediaResponse.ok) throw new Error("Could not read Flow image");
      const bytes = await mediaResponse.arrayBuffer();
      const fileName = result.file.split("/").pop() || "flow-result.jpg";
      const uploadResponse = await fetch("/api/watermark/upload", {
        method: "POST",
        headers: { "X-File-Name": encodeURIComponent(fileName), "Content-Type": "application/octet-stream" },
        body: bytes,
      });
      if (!uploadResponse.ok) {
        const body = (await uploadResponse.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error ?? "Could not send image to Watermark");
      }
      onClose();
      go("watermark");
      notify("Loaded into Watermark — choose a model and click Remove watermark");
    }, notifyError);
  const setStatus = (resultId: string, status: string) =>
    run(resultId, async () => {
      await api(`/api/results/${resultId}/${status}`, { method: "POST" });
      await onChanged();
      if (status === ResultStatus.DISCARDED) notify("Image discarded", "ok", { label: "Undo", run: () => setStatus(resultId, ResultStatus.PENDING) });
    }, notifyError);
  const removeResult = (resultId: string) => {
    if (!confirm("Permanently delete this file?")) return;
    run(resultId, async () => {
      await api(`/api/results/${resultId}`, { method: "DELETE" });
      await onChanged();
      notify("File deleted");
    }, notifyError);
  };
  const newPost = () =>
    run("post", async () => {
      const resultIds = unpostedApprovedResults.map((result) => result.id).slice(0, 10);
      const [publication, results, allPublications, metrics] = await Promise.all([
        api<Publication>("/api/publications", { json: { resultIds } }),
        api<FlowResult[]>("/api/results"), api<Publication[]>("/api/publications"), api<MetricsRow[]>("/api/insights"),
      ]);
      setEditing({ publication, results: results.filter((result) => result.status === ResultStatus.GOOD), bestHours: bestHoursOf(allPublications, metrics) });
    }, notifyError);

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
          {candidate.media[candidate.mediaIndex]?.type === "VIDEO" && candidate.media[candidate.mediaIndex]?.url ? (
            <video className="big" src={candidate.media[candidate.mediaIndex]!.url ?? undefined} poster={candidate.media[candidate.mediaIndex]!.thumbnailUrl ?? undefined} controls muted playsInline preload="metadata" />
          ) : (
            <IgImage className="big" item={candidate.media[candidate.mediaIndex]} title={`Reference: image ${candidate.mediaIndex + 1}`} />
          )}
          {mediaCount > 1 && (
            <>
              <div className="strip">
                {candidate.media.map((mediaItem, index) => (
                  <button key={index} type="button" className={"thumb" + (index === candidate.mediaIndex ? " selected" : "")} disabled={!!busy}
                    aria-label={`Image ${index + 1}${candidate.ideas[index] ? ", has a prompt" : ""}`} aria-pressed={index === candidate.mediaIndex}
                    onClick={() => index !== candidate.mediaIndex && patchCandidate({ mediaIndex: index })}>
                    <IgImage item={mediaItem} title={candidate.ideas[index] ? "Has a prompt" : "No prompt yet"} />
                    {candidate.ideas[index] && <span className="tick">✓</span>}
                  </button>
                ))}
              </div>
              <div className="small muted">Image {candidate.mediaIndex + 1}/{mediaCount}. Each image keeps its own prompt; new Flow images count as made from this one.</div>
            </>
          )}
          <div className="small muted">
            {candidate.post?.username ? "@" + candidate.post.username + " · " : ""}
            {candidate.post && <a href={candidate.post.permalink} target="_blank" rel="noreferrer">original post</a>}
          </div>
        </aside>
        <div className="studio-step col grow">
          {candidate.error && !working && <div className="error">{candidate.error}</div>}

          {step === 1 && (
            <>
              <h2>① {isVideo ? "Video prompt" : "Prompt"} for {isVideo ? "video" : "image"} {candidate.mediaIndex + 1}</h2>
              {isVideo && (
                <p className="small muted">
                  This reference is a Reel, so the prompt asks for a short vertical video (about 10 s, 9:16, one shot).
                  In Google Flow, make a video, not an image, then drop the MP4 here (25 MB at most). Videos are posted by hand for now.
                </p>
              )}
              {working ? (
                <Working hint="usually 2-10 s" steps={[[isVideo ? "Sampling 5 frames from the Reel" : `Getting image ${candidate.mediaIndex + 1} from Instagram`, 2.5], ["Gemini is writing the prompt and the caption", 30]]} />
              ) : idea ? (
                <>
                  <textarea rows={12} value={prompt} aria-label={isVideo ? "Flow video prompt" : "Flow prompt"} onChange={(event) => setPrompt(event.target.value)}
                    onBlur={() => prompt !== idea.prompt && patchCandidate({ prompt })} />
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
                      <p className="small muted">{idea.draft.hashtags.map((tag) => "#" + tag).join(" ")}</p>
                    </details>
                  )}
                </>
              ) : (
                <p className="muted">No prompt for image {candidate.mediaIndex + 1} yet.{mediaCount > 1 ? " Choose another image on the left, or write one for this image." : ""}</p>
              )}
              <div className="row">
                <input className="grow" disabled={working} placeholder="Optional note for the AI, e.g. 'make it a beach'" value={note} onChange={(event) => setNote(event.target.value)} />
                <button className={idea ? "" : "primary"} disabled={!!busy} onClick={writePrompt}>
                  {idea ? "Rewrite prompt" : mediaCount > 1 ? `Write prompt for image ${candidate.mediaIndex + 1}` : "Write prompt"}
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
              {candidate.results.length > 0 ? (
                <>
                  <p className="small muted">Click an image to see it next to the reference (keys G good · D discard · U undo).</p>
                  <div className="results">
                    {candidate.results.map((result) => (
                      <figure key={result.id} className={"result " + result.status}>
                        <button type="button" className="img-button" onClick={() => setReview(result.id)} aria-label="Compare with the reference">
                          <ResultMedia file={result.file} alt="Flow result" />
                        </button>
                        {result.mediaIndex !== null && mediaCount > 1 && <span className="from">from image {result.mediaIndex + 1}</span>}
                        {!shapeOk(result) && <span className="shape" title="Instagram needs 4:5 to 1.91:1">{result.width}×{result.height}</span>}
                        {inPost.has(result.id) && <span className="from in-post status-label">in a post</span>}
                        <figcaption className="col" style={{ gap: 6 }}>
                          <div className="row"><ResultButtons r={result} busy={busy === result.id} inPost={inPost.has(result.id)} onStatus={(status) => setStatus(result.id, status)} onRemove={() => removeResult(result.id)} /></div>
                          {watermarkEnabled && (
                            <button type="button" disabled={!!busy} onClick={() => sendToWatermark(result)}>
                              {busy === "wm:" + result.id ? "Sending…" : "Clean watermark →"}
                            </button>
                          )}
                        </figcaption>
                      </figure>
                    ))}
                  </div>
                </>
              ) : null}
              {approvedResults.length > 0 && <div className="row"><div className="grow" /><button className="primary" onClick={() => setStep(3)}>Next: Post →</button></div>}
            </>
          )}

          {step === 3 && (
            <>
              <h2>③ Post</h2>
              {approvedResults.length === 0 ? (
                <p className="muted">No approved image yet. Approve Flow images in step 2.</p>
              ) : (
                <>
                  <div className="results">
                    {approvedResults.map((result) => (
                      <figure key={result.id} className="result good">
                        <ResultMedia file={result.file} alt="Good Flow result" />
                        {inPost.has(result.id) && <span className="from in-post status-label">in a post</span>}
                      </figure>
                    ))}
                  </div>
                  {unpostedApprovedResults.length ? (
                    <div className="row">
                      <button className="primary" disabled={!!busy} onClick={newPost}>
                        {busy === "post" ? "Opening…" : `New post with ${unpostedApprovedResults.length} image${unpostedApprovedResults.length > 1 ? "s (carousel)" : ""}`}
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
      {review && <Compare c={candidate} rid={review} busy={!!busy} onMove={setReview} onClose={() => setReview(null)} onStatus={setStatus} />}
      {editing && (
        <PostModal pub={editing.publication} results={editing.results} ready={editing.results.filter((result) => !inPost.has(result.id))}
          autoPublish={autoPublish} notify={notify} bestHours={editing.bestHours}
          onClose={async () => {
            setEditing(null);
            await onChanged();
          }} />
      )}
    </Modal>
  );
}
