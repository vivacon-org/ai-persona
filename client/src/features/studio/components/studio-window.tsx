import classes from "@/features/studio/styles/classes";
import { joinClasses } from "@/shared/styles/join-classes";
import { I18N_KEYS, tr } from "@/shared/i18n";
import type { State, Notify, Tab, PreviewMedia, MediaItem } from "@/shared/types";
import { CloseButton, MediaThumbnail, Modal, Working, Button, ButtonLink } from "@/shared/components";
import {
  postPreviews,
  resultPreview,
  mediaUrl,
  prepareUpload,
  typing as isTyping,
  extractVideoFrames,
  copy,
} from "@/shared/utils";
import { ResultStatus } from "@/shared/enums";
import { useEffect, useState } from "react";
import { api } from "@/shared/api";
import type { CandidateView, FlowResult, Idea } from "@/features/studio/types";
import { useBusy } from "@/shared/hooks";
import { Compare } from "./compare";
import { DropZone } from "./drop-zone";
import { ResultButtons } from "./result-buttons";
import { shapeOk } from "@/features/studio/utils/shape-ok";
import { type Stage } from "@/features/studio/utils/stage";
import { FLOW_URL } from "@/features/studio/utils/flow-url";
import { Steps } from "./steps";
import type { Step } from "./steps";
import { stepOf } from "./steps";
import { PostModal, bestHoursOf, type MetricsRow, type Publication } from "@/features/publishing";

/** One post idea in a large window: reference on the left, the chosen step on the right. */
export function StudioWindow({
  c: candidate,
  stage,
  inPost,
  notify,
  go,
  autoPublish,
  watermarkEnabled,
  position,
  onPrev,
  onNext,
  onClose,
  onChanged,
}: {
  c: CandidateView;
  stage: Stage;
  inPost: Set<string>;
  notify: Notify;
  go: (tab: Tab) => void;
  autoPublish: boolean;
  watermarkEnabled: boolean;
  position: string;
  onPrev: (() => void) | null;
  onNext: (() => void) | null;
  onClose: () => void;
  onChanged: () => Promise<void>;
}) {
  const [step, setStep]: State<Step> = useState<Step>(stepOf(stage));
  const [busy, run]: readonly [
    string | null,
    (key: string, action: () => Promise<void>, onError: (message: string) => void) => Promise<void>,
  ] = useBusy();
  const [note, setNote]: State<string> = useState("");
  const [review, setReview]: State<string | null> = useState<string | null>(null);
  const [editing, setEditing]: State<{ publication: Publication; results: FlowResult[]; bestHours: number[] } | null> =
    useState<{ publication: Publication; results: FlowResult[]; bestHours: number[] } | null>(null);
  const idea: Idea | null = candidate.ideas[candidate.mediaIndex] ?? null;
  // A Reel gets a video prompt (older ideas have no kind: they were written as image prompts)
  const isVideo: boolean = idea ? idea.kind === "video" : candidate.media[candidate.mediaIndex]?.type === "VIDEO";
  const [prompt, setPrompt]: State<string> = useState(idea?.prompt ?? "");
  useEffect(() => setPrompt(idea?.prompt ?? ""), [idea?.prompt, candidate.mediaIndex]);
  const notifyError: (message: string) => void = (message: string) => notify(message, "error");
  const working: boolean = busy === "prompt";
  const mediaCount: number = candidate.media.length;
  const approvedResults: FlowResult[] = candidate.results.filter((result) => result.status === ResultStatus.GOOD);
  const unpostedApprovedResults: FlowResult[] = approvedResults.filter((result) => !inPost.has(result.id));
  const references: PreviewMedia[] = postPreviews(candidate.media, candidate.post?.permalink);
  const results: PreviewMedia[] = candidate.results.map((result, index) =>
    resultPreview(result.file, tr(I18N_KEYS.FLOW_RESULT_VALUE1, { value1: index + 1 })),
  );
  const approved: PreviewMedia[] = approvedResults.map((result, index) =>
    resultPreview(result.file, tr(I18N_KEYS.APPROVED_FLOW_RESULT_VALUE1, { value1: index + 1 })),
  );

  // J / K: previous / next post idea (not while typing or while another window is on top).
  useEffect(() => {
    const handleKeyDown: (event: KeyboardEvent) => void = (event: KeyboardEvent) => {
      if (
        isTyping(event) ||
        document.querySelectorAll(`.${classes.modal}`).length > 1 ||
        event.metaKey ||
        event.ctrlKey
      )
        return;
      const pressedKey: string = event.key.toLowerCase();
      if (pressedKey === "j" && onNext) onNext();
      else if (pressedKey === "k" && onPrev) onPrev();
      else if (pressedKey === "1" || pressedKey === "2" || pressedKey === "3") setStep(Number(pressedKey) as Step);
      else return;
      event.preventDefault();
    };
    addEventListener("keydown", handleKeyDown);
    return () => removeEventListener("keydown", handleKeyDown);
  }, [onNext, onPrev]);

  const patchCandidate: (body: { mediaIndex?: number; prompt?: string }) => Promise<void> = (body: {
    mediaIndex?: number;
    prompt?: string;
  }) =>
    run(
      "patch",
      async () => {
        await api(`/api/candidates/${candidate.id}`, { method: "PATCH", json: body });
        await onChanged();
      },
      notifyError,
    );
  const chooseReference: { label: string; onChoose: (index: number) => void } | undefined =
    mediaCount > 1 && !busy
      ? {
          label: I18N_KEYS.USE_AS_REFERENCE,
          onChoose: (index: number) => {
            if (index !== candidate.mediaIndex) void patchCandidate({ mediaIndex: index });
          },
        }
      : undefined;
  const writePrompt: () => void = () => {
    if (
      idea &&
      !confirm(
        tr(I18N_KEYS.REPLACE_PROMPT_IMAGE_USES, {
          value1: candidate.mediaIndex + 1,
          value2: prompt !== idea.prompt ? " " + tr(I18N_KEYS.YOUR_EDITS_ARE_LOST) : "",
        }),
      )
    )
      return;
    run(
      "prompt",
      async () => {
        let frameCount: number = 0;
        let durationSec: number = 0;
        const refItem: MediaItem | undefined = candidate.media[candidate.mediaIndex];
        if (isVideo && refItem?.url) {
          try {
            const extracted: { frames: Blob[]; durationSec: number } = await extractVideoFrames(refItem.url, 5);
            durationSec = extracted.durationSec;
            // Upload each frame as raw JPEG bytes (same pattern as Flow results, no multipart overhead).
            await Promise.all(
              extracted.frames.map((blob, frameIndex) =>
                api(`/api/candidates/${candidate.id}/frames?mediaIndex=${candidate.mediaIndex}&frame=${frameIndex}`, {
                  method: "POST",
                  body: blob,
                  headers: { "Content-Type": "image/jpeg" },
                }),
              ),
            );
            frameCount = extracted.frames.length;
          } catch {
            frameCount = 0; // CORS or codec issue: server falls back to the Reel's cover image
          }
        }
        await api(`/api/candidates/${candidate.id}/prompt`, { json: { note, frameCount, durationSec } });
        await onChanged();
        notify(tr(I18N_KEYS.PROMPT_AND_CAPTION_READY));
      },
      (message) => {
        notifyError(message);
        onChanged();
      },
    );
  };
  const discard: () => void = () => {
    if (!confirm(tr(I18N_KEYS.DISCARD_POST_IDEA_RETURN))) return;
    run(
      "discard",
      async () => {
        await api(`/api/candidates/${candidate.id}/discard`, { method: "POST" });
        onClose();
        await onChanged();
        notify(tr(I18N_KEYS.RETURNED_TO_TRENDS));
      },
      notifyError,
    );
  };
  const upload: (files: FileList | File[]) => Promise<void> = (files: FileList | File[]) =>
    run(
      "upload",
      async () => {
        // One request per file, raw bytes, in parallel: the server stores them without parsing a form.
        const uploadOutcomes: PromiseSettledResult<void>[] = await Promise.allSettled(
          Array.from(files).map(async (file) => {
            const prepared: { file: File; width: number; height: number } = await prepareUpload(file); // JPEG for images; videos as they are; refuses over 25 MB
            await api<FlowResult>(`/api/candidates/${candidate.id}/results?w=${prepared.width}&h=${prepared.height}`, {
              method: "POST",
              body: prepared.file,
              headers: { "Content-Type": prepared.file.type || "image/jpeg" },
            });
          }),
        );
        const failed: PromiseRejectedResult[] = uploadOutcomes.filter(
          (outcome): outcome is PromiseRejectedResult => outcome.status === "rejected",
        );
        await onChanged();
        if (failed.length)
          throw new Error(
            tr(I18N_KEYS.FILE_S_FAILED, {
              value1: failed.length,
              value2: uploadOutcomes.length,
              value3: (failed[0]!.reason as Error).message,
            }),
          );
        notify(tr(I18N_KEYS.ADDED_IMAGES_SAVED_JPEG));
      },
      notifyError,
    );

  // Ctrl+V paste images directly in Step 2 (e.g. Copy image from Google Flow).
  useEffect(() => {
    if (step !== 2) return;
    const onPaste: (event: ClipboardEvent) => void = (event: ClipboardEvent) => {
      const target: HTMLElement | null = event.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable)) return;
      if (document.querySelectorAll(`.${classes.modal}`).length > 1 || busy) return;
      const files: File[] = Array.from(event.clipboardData?.items ?? [])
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

  const copyAndOpenFlow: () => Promise<void> = async () => {
    try {
      await copy(prompt);
      notify(tr(I18N_KEYS.PROMPT_COPIED_PASTE_GOOGLE));
    } catch {
      notify(tr(I18N_KEYS.OPENED_GOOGLE_FLOW_COPY));
    }
    window.open(FLOW_URL, "_blank", "noopener,noreferrer");
    setStep(2);
  };

  const sendToWatermark: (result: FlowResult) => Promise<void> = (result: FlowResult) =>
    run(
      "wm:" + result.id,
      async () => {
        const mediaResponse: Response = await fetch(mediaUrl(result.file));
        if (!mediaResponse.ok) throw new Error(tr(I18N_KEYS.COULD_NOT_READ_FLOW));
        const bytes: ArrayBuffer = await mediaResponse.arrayBuffer();
        const fileName: string = result.file.split("/").pop() || "flow-result.jpg";
        const uploadResponse: Response = await fetch("/api/watermark/upload", {
          method: "POST",
          headers: { "X-File-Name": encodeURIComponent(fileName), "Content-Type": "application/octet-stream" },
          body: bytes,
        });
        if (!uploadResponse.ok) {
          const body: { error?: string } = (await uploadResponse.json().catch(() => ({}))) as { error?: string };
          throw new Error(body.error ?? tr(I18N_KEYS.COULD_NOT_SEND_IMAGE));
        }
        onClose();
        go("watermark");
        notify(tr(I18N_KEYS.LOADED_WATERMARK_CHOOSE_MODEL));
      },
      notifyError,
    );
  const setStatus: (resultId: string, status: string) => Promise<void> = (resultId: string, status: string) =>
    run(
      resultId,
      async () => {
        await api(`/api/results/${resultId}/${status}`, { method: "POST" });
        await onChanged();
        if (status === ResultStatus.DISCARDED)
          notify(tr(I18N_KEYS.IMAGE_DISCARDED), "ok", {
            label: I18N_KEYS.UNDO,
            run: () => setStatus(resultId, ResultStatus.PENDING),
          });
      },
      notifyError,
    );
  const removeResult: (resultId: string) => void = (resultId: string) => {
    if (!confirm(tr(I18N_KEYS.PERMANENTLY_DELETE_THIS_FILE))) return;
    run(
      resultId,
      async () => {
        await api(`/api/results/${resultId}`, { method: "DELETE" });
        await onChanged();
        notify(tr(I18N_KEYS.FILE_DELETED));
      },
      notifyError,
    );
  };
  const newPost: () => Promise<void> = () =>
    run(
      "post",
      async () => {
        const resultIds: string[] = unpostedApprovedResults.map((result) => result.id).slice(0, 10);
        const [publication, results, allPublications, metrics]: [
          Publication,
          FlowResult[],
          Publication[],
          MetricsRow[],
        ] = await Promise.all([
          api<Publication>("/api/publications", { json: { resultIds } }),
          api<FlowResult[]>("/api/results"),
          api<Publication[]>("/api/publications"),
          api<MetricsRow[]>("/api/insights"),
        ]);
        setEditing({
          publication,
          results: results.filter((result) => result.status === ResultStatus.GOOD),
          bestHours: bestHoursOf(allPublications, metrics),
        });
      },
      notifyError,
    );

  return (
    <Modal title={tr(I18N_KEYS.POST_IDEA)} onClose={onClose} wide>
      <header className={joinClasses(classes.bar, classes.studioHead)}>
        <Button
          disabled={!onPrev}
          onClick={onPrev ?? undefined}
          aria-label={tr(I18N_KEYS.PREVIOUS_POST_IDEA)}
          title={tr(I18N_KEYS.PREVIOUS_K)}
        >
          ‹
        </Button>
        <span className={joinClasses(classes.small, classes.muted)}>{position}</span>
        <Button
          disabled={!onNext}
          onClick={onNext ?? undefined}
          aria-label={tr(I18N_KEYS.NEXT_POST_IDEA)}
          title={tr(I18N_KEYS.NEXT_J)}
        >
          ›
        </Button>
        <Steps stage={stage} current={step} onStep={setStep} />
        <div className={classes.grow} />
        <span className={joinClasses(classes.small, classes.muted, classes.keys)}>{tr(I18N_KEYS.KEYS_1_2_3)}</span>
        <Button
          variant="danger-quiet"
          disabled={!!busy || stage === "posted"}
          title={stage === "posted" ? tr(I18N_KEYS.POST_DISCARD_POST_POSTS) : tr(I18N_KEYS.DISCARD_RETURN_TRENDS)}
          onClick={discard}
        >
          {tr(I18N_KEYS.DISCARD)}
        </Button>
        <CloseButton onClick={onClose} />
      </header>
      <div className={classes.studioBody}>
        <aside className={classes.thumbs}>
          <MediaThumbnail
            className={classes.big}
            items={references}
            index={candidate.mediaIndex}
            {...(chooseReference ? { action: chooseReference } : {})}
          />
          {mediaCount > 1 && (
            <>
              <div className={classes.strip}>
                {references.map((_, index) => (
                  <div className={classes.referenceThumb} key={index}>
                    <MediaThumbnail
                      className={joinClasses(classes.thumb, index === candidate.mediaIndex ? classes.selected : "")}
                      items={references}
                      index={index}
                      {...(chooseReference ? { action: chooseReference } : {})}
                    />
                    {candidate.ideas[index] && (
                      <span className={classes.tick} title={tr(I18N_KEYS.HAS_A_PROMPT)}>
                        ✓
                      </span>
                    )}
                  </div>
                ))}
              </div>
              <div className={joinClasses(classes.small, classes.muted)}>
                {tr(I18N_KEYS.IMAGE)} {candidate.mediaIndex + 1}/{mediaCount}
                {tr(I18N_KEYS.EACH_IMAGE_KEEPS_OWN)}
              </div>
            </>
          )}
          <div className={joinClasses(classes.small, classes.muted)}>
            {candidate.post?.username ? "@" + candidate.post.username + " · " : ""}
            {candidate.post && (
              <a href={candidate.post.permalink} target="_blank" rel="noreferrer">
                {tr(I18N_KEYS.ORIGINAL_POST_LOWERCASE)}
              </a>
            )}
          </div>
        </aside>
        <div className={joinClasses(classes.studioStep, classes.col, classes.grow)}>
          {candidate.error && !working && <div className={classes.error}>{candidate.error}</div>}

          {step === 1 && (
            <>
              <h2>
                ① {isVideo ? tr(I18N_KEYS.VIDEO_PROMPT) : tr(I18N_KEYS.PROMPT)} {tr(I18N_KEYS.FOR)}{" "}
                {isVideo ? "video" : "image"} {candidate.mediaIndex + 1}
              </h2>
              {isVideo && (
                <p className={joinClasses(classes.small, classes.muted)}>{tr(I18N_KEYS.REFERENCE_REEL_SO_PROMPT)}</p>
              )}
              {working ? (
                <Working
                  hint={tr(I18N_KEYS.USUALLY_2_10_S)}
                  steps={[
                    [
                      isVideo
                        ? tr(I18N_KEYS.SAMPLING_5_FRAMES_REEL)
                        : tr(I18N_KEYS.GETTING_IMAGE_INSTAGRAM, { value1: candidate.mediaIndex + 1 }),
                      2.5,
                    ],
                    [tr(I18N_KEYS.GEMINI_WRITING_PROMPT_CAPTION), 30],
                  ]}
                />
              ) : idea ? (
                <>
                  <textarea
                    rows={12}
                    value={prompt}
                    aria-label={isVideo ? tr(I18N_KEYS.FLOW_VIDEO_PROMPT) : tr(I18N_KEYS.FLOW_PROMPT)}
                    onChange={(event) => setPrompt(event.target.value)}
                    onBlur={() => prompt !== idea.prompt && patchCandidate({ prompt })}
                  />
                  <div className={classes.row}>
                    <Button variant="primary" onClick={() => void copyAndOpenFlow()}>
                      {tr(I18N_KEYS.COPY_OPEN_FLOW)}
                    </Button>
                    <Button
                      onClick={() =>
                        copy(prompt).then(() =>
                          notify(isVideo ? tr(I18N_KEYS.VIDEO_PROMPT_COPIED) : tr(I18N_KEYS.PROMPT_COPIED)),
                        )
                      }
                    >
                      {tr(I18N_KEYS.COPY_PROMPT)}
                    </Button>
                    <div className={classes.grow} />
                    <Button onClick={() => setStep(2)}>{tr(I18N_KEYS.NEXT_FLOW_IMAGES)}</Button>
                  </div>
                  {idea.draft && (
                    <details>
                      <summary className={joinClasses(classes.small, classes.muted)}>
                        {tr(I18N_KEYS.POST_DRAFT_SAME_AI)}
                      </summary>
                      <p className={classes.small}>{idea.draft.caption}</p>
                      <p className={joinClasses(classes.small, classes.muted)}>
                        {idea.draft.hashtags.map((tag) => "#" + tag).join(" ")}
                      </p>
                    </details>
                  )}
                </>
              ) : (
                <p className={classes.muted}>
                  {tr(I18N_KEYS.NO_PROMPT_FOR_IMAGE)} {candidate.mediaIndex + 1} {tr(I18N_KEYS.YET)}
                  {mediaCount > 1 ? " " + tr(I18N_KEYS.CHOOSE_ANOTHER_IMAGE_LEFT) : ""}
                </p>
              )}
              <div className={classes.row}>
                <input
                  className={classes.grow}
                  disabled={working}
                  placeholder={tr(I18N_KEYS.OPTIONAL_NOTE_AI_E)}
                  value={note}
                  onChange={(event) => setNote(event.target.value)}
                />
                <Button className={idea ? "" : classes.primary} disabled={!!busy} onClick={writePrompt}>
                  {idea
                    ? tr(I18N_KEYS.REWRITE_PROMPT)
                    : mediaCount > 1
                      ? tr(I18N_KEYS.WRITE_PROMPT_IMAGE, { value1: candidate.mediaIndex + 1 })
                      : tr(I18N_KEYS.WRITE_PROMPT)}
                </Button>
              </div>
            </>
          )}

          {step === 2 && (
            <>
              <div className={classes.row}>
                <h2 style={{ margin: 0 }}>{tr(I18N_KEYS.NUMBER_2_FLOW_IMAGES)}</h2>
                <span className={classes.grow} />
                {idea && (
                  <Button type="button" onClick={() => copy(prompt).then(() => notify(tr(I18N_KEYS.PROMPT_COPIED)))}>
                    {tr(I18N_KEYS.COPY_PROMPT)}
                  </Button>
                )}
                <ButtonLink href={FLOW_URL} target="_blank" rel="noreferrer">
                  {tr(I18N_KEYS.OPEN_GOOGLE_FLOW_EXTERNAL)}
                </ButtonLink>
              </div>
              {!idea && (
                <p className={joinClasses(classes.small, classes.muted)}>{tr(I18N_KEYS.TIP_WRITE_PROMPT_FIRST)}</p>
              )}
              <DropZone busy={busy === "upload"} onFiles={upload} />
              {candidate.results.length > 0 ? (
                <>
                  <p className={joinClasses(classes.small, classes.muted)}>
                    {tr(I18N_KEYS.CHOOSE_COMPARE_REVIEW_RESULT)}
                  </p>
                  <div className={classes.results}>
                    {candidate.results.map((result, index) => (
                      <figure key={result.id} className={joinClasses(classes.result, classes[result.status])}>
                        <MediaThumbnail items={results} index={index} />
                        {result.mediaIndex !== null && mediaCount > 1 && (
                          <span className={classes.from}>
                            {tr(I18N_KEYS.FROM_IMAGE)} {result.mediaIndex + 1}
                          </span>
                        )}
                        {!shapeOk(result) && (
                          <span className={classes.shape} title={tr(I18N_KEYS.INSTAGRAM_NEEDS_4_5)}>
                            {result.width}×{result.height}
                          </span>
                        )}
                        {inPost.has(result.id) && (
                          <span className={joinClasses(classes.from, classes.inPost, classes.statusLabel)}>
                            {tr(I18N_KEYS.IN_A_POST_LOWERCASE)}
                          </span>
                        )}
                        <figcaption className={classes.col} style={{ gap: 6 }}>
                          <div className={classes.row}>
                            <ResultButtons
                              r={result}
                              busy={busy === result.id}
                              inPost={inPost.has(result.id)}
                              onStatus={(status) => setStatus(result.id, status)}
                              onRemove={() => removeResult(result.id)}
                            />
                          </div>
                          <Button type="button" onClick={() => setReview(result.id)}>
                            {tr(I18N_KEYS.COMPARE_WITH_REFERENCE)}
                          </Button>
                          {watermarkEnabled && (
                            <Button type="button" disabled={!!busy} onClick={() => sendToWatermark(result)}>
                              {busy === "wm:" + result.id ? tr(I18N_KEYS.SENDING) : tr(I18N_KEYS.CLEAN_WATERMARK)}
                            </Button>
                          )}
                        </figcaption>
                      </figure>
                    ))}
                  </div>
                </>
              ) : null}
              {approvedResults.length > 0 && (
                <div className={classes.row}>
                  <div className={classes.grow} />
                  <Button variant="primary" onClick={() => setStep(3)}>
                    {tr(I18N_KEYS.NEXT_POST)}
                  </Button>
                </div>
              )}
            </>
          )}

          {step === 3 && (
            <>
              <h2>{tr(I18N_KEYS.NUMBER_3_POST)}</h2>
              {approvedResults.length === 0 ? (
                <p className={classes.muted}>{tr(I18N_KEYS.NO_APPROVED_IMAGE_YET)}</p>
              ) : (
                <>
                  <div className={classes.results}>
                    {approvedResults.map((result, index) => (
                      <figure key={result.id} className={joinClasses(classes.result, classes.good)}>
                        <MediaThumbnail items={approved} index={index} />
                        {inPost.has(result.id) && (
                          <span className={joinClasses(classes.from, classes.inPost, classes.statusLabel)}>
                            {tr(I18N_KEYS.IN_A_POST_LOWERCASE)}
                          </span>
                        )}
                      </figure>
                    ))}
                  </div>
                  {unpostedApprovedResults.length ? (
                    <div className={classes.row}>
                      <Button variant="primary" disabled={!!busy} onClick={newPost}>
                        {busy === "post"
                          ? tr(I18N_KEYS.OPENING)
                          : tr(I18N_KEYS.NEW_POST_IMAGE, {
                              value1: unpostedApprovedResults.length,
                              value2: unpostedApprovedResults.length > 1 ? tr(I18N_KEYS.S_CAROUSEL) : "",
                            })}
                      </Button>
                      <span className={joinClasses(classes.small, classes.muted)}>
                        {tr(I18N_KEYS.CAPTION_HASHTAGS_COME_AI)}
                      </span>
                    </div>
                  ) : (
                    <p className={joinClasses(classes.small, classes.muted)}>{tr(I18N_KEYS.ALL_GOOD_IMAGES_POST)}</p>
                  )}
                </>
              )}
            </>
          )}
        </div>
      </div>
      {review && (
        <Compare
          c={candidate}
          rid={review}
          busy={!!busy}
          onMove={setReview}
          onClose={() => setReview(null)}
          onStatus={setStatus}
        />
      )}
      {editing && (
        <PostModal
          pub={editing.publication}
          results={editing.results}
          ready={editing.results.filter((result) => !inPost.has(result.id))}
          autoPublish={autoPublish}
          notify={notify}
          bestHours={editing.bestHours}
          onClose={async () => {
            setEditing(null);
            await onChanged();
          }}
        />
      )}
    </Modal>
  );
}
