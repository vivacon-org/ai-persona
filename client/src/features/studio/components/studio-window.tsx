import type { StudioWatermarkSlot } from "@/shared/types/studio-watermark";
import classes from "@/features/studio/styles/classes";
import { joinClasses } from "@/shared/styles/join-classes";
import { I18N_KEYS, tr } from "@/shared/i18n";
import type { State, Notify, Status, Tab, PreviewMedia } from "@/shared/types";
import {
  InfiniteList,
  CloseButton,
  FeatureNotice,
  Icon,
  IconButton,
  MediaPoster,
  MediaThumbnail,
  Modal,
  StatusMessage,
  Working,
  Button,
  ButtonLink,
  NativeSelect,
} from "@/shared/components";
import {
  errorMessage,
  featureReady,
  postPreviews,
  resultPreview,
  prepareUpload,
  typing as isTyping,
  copy,
} from "@/shared/utils";
import { ResultStatus } from "@/shared/enums";
import { useEffect, useState, type JSX } from "react";
import { api, uploadMedia } from "@/shared/api";
import type { CandidateView, FlowResult, Idea } from "@/features/studio/types";
import { useBusy } from "@/shared/hooks";
import { Compare } from "./compare";
import { DropZone } from "./drop-zone";
import { PromptParts } from "./prompt-parts";
import { ReferenceVideo } from "./reference-video";
import { ResultButtons } from "./result-buttons";
import { joinPrompt, splitPrompt } from "@/features/studio/utils/prompt-parts";
import { shapeOk } from "@/features/studio/utils/shape-ok";
import { type Stage } from "@/features/studio/utils/stage";
import { copyAndOpenFlow } from "@/features/studio/utils/copy-and-open-flow";
import { FLOW_URL } from "@/features/studio/utils/flow-url";
import { Steps } from "./steps";
import type { Step } from "./steps";
import { stepOf } from "./steps";
import { PostModal, bestHoursOf, type MetricsRow, type Publication } from "@/features/publishing";
import {
  IMAGE_SIZES,
  parseImageSize,
  PresetPicker,
  usePersonaLibrary,
  type PersonaLibrary,
  type StylePreset,
} from "@/features/persona";

/** The server then takes the shape of the reference. */
const ORIGINAL_SIZE: string = "original";

/** One post idea in a large window: reference on the left, the chosen step on the right. */
export function StudioWindow({
  c: candidate,
  stage,
  inPost,
  notify,
  go,
  status,
  renderWatermark,
  position,
  onPrev,
  onNext,
  onClose,
  onChanged,
}: StudioWatermarkSlot & {
  c: CandidateView;
  stage: Stage;
  inPost: Set<string>;
  notify: Notify;
  go: (tab: Tab) => void;
  status: Status | null;
  position: string;
  onPrev: (() => void) | null;
  onNext: (() => void) | null;
  onClose: () => void;
  onChanged: () => Promise<void>;
}): JSX.Element {
  const stageStep: Step = stepOf(stage);
  const [step, setStep]: State<Step> = useState<Step>(stageStep);
  // Next and Open Flow can advance the workflow before a result has been saved.
  const [reached, setReached]: State<Step> = useState<Step>(stageStep);
  const latest: Step = reached > stageStep ? reached : stageStep;
  const advance: (target: Step) => void = (target) => {
    setReached((previous) => (target > previous ? target : previous));
    setStep(target);
  };
  const [busy, run]: readonly [
    string | null,
    (key: string, action: () => Promise<void>, onError: (message: string) => void) => Promise<void>,
  ] = useBusy();
  const [note, setNote]: State<string> = useState("");
  // The Reel's own video, added by the user when Instagram does not share it.
  const [referenceVideo, setReferenceVideo]: State<File | null> = useState<File | null>(null);
  const [review, setReview]: State<string | null> = useState<string | null>(null);
  const [editing, setEditing]: State<{ publication: Publication; results: FlowResult[]; bestHours: number[] } | null> =
    useState<{ publication: Publication; results: FlowResult[]; bestHours: number[] } | null>(null);
  const [imageSize, setImageSize]: State<string> = useState(ORIGINAL_SIZE);
  const [imageCount, setImageCount]: State<number> = useState(1);
  const [direction, setDirection]: State<string> = useState("");
  // The Persona tab: her style presets, how many reference images are pinned, and whether an image model is connected.
  const { data: library }: { data: PersonaLibrary | undefined } = usePersonaLibrary(true, notify);
  const presets: StylePreset[] = library?.presets ?? [];
  const idea: Idea | null = candidate.ideas[candidate.mediaIndex] ?? null;
  // The preset the prompt was written with stays chosen for the image, until another one is picked.
  const [presetId, setPresetId]: State<string | null> = useState<string | null>(idea?.presetId ?? null);
  useEffect(() => setPresetId(idea?.presetId ?? null), [candidate.id, candidate.mediaIndex, idea?.presetId]);
  // A Reel gets a video prompt (older ideas have no kind: they were written as image prompts)
  const isVideo: boolean = idea ? idea.kind === "video" : candidate.media[candidate.mediaIndex]?.type === "VIDEO";
  const [videoLink, setVideoLink]: State<string> = useState(idea?.brief.videoUrl ?? "");
  useEffect(() => {
    setReferenceVideo(null);
    setVideoLink(idea?.brief.videoUrl ?? "");
  }, [candidate.id, candidate.mediaIndex]);
  const [prompt, setPrompt]: State<string> = useState(idea?.prompt ?? "");
  useEffect(() => setPrompt(idea?.prompt ?? ""), [idea?.prompt, candidate.mediaIndex]);
  const promptParts: string[] = splitPrompt(prompt);
  const notifyError: (message: string) => void = (message: string) => notify(message, "error");
  const working: boolean = busy === "prompt";
  const leaveTo: (tab: Tab) => void = (tab: Tab) => {
    onClose();
    go(tab);
  };
  const mediaCount: number = candidate.media.length;
  const approvedResults: FlowResult[] = candidate.results.filter((result) => result.status === ResultStatus.GOOD);
  const unpostedApprovedResults: FlowResult[] = approvedResults.filter((result) => !inPost.has(result.id));
  const references: PreviewMedia[] = postPreviews(candidate.media, candidate.post?.permalink, candidate.post?.id);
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
      else if (/^[1-4]$/.test(pressedKey)) {
        const target: Step = Number(pressedKey) as Step;
        if (target > latest) return;
        setStep(target);
      } else return;
      event.preventDefault();
    };
    addEventListener("keydown", handleKeyDown);
    return () => removeEventListener("keydown", handleKeyDown);
  }, [onNext, onPrev, latest]);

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
  const chooseReferenceVideo: (file: File | null) => Promise<void> = async (file: File | null) => {
    try {
      setReferenceVideo(file && (await prepareUpload(file)).file); // refuses other video types and over 25 MB
    } catch (error) {
      notifyError(errorMessage(error));
    }
  };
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
        let videoKey: string | undefined;
        if (isVideo && referenceVideo) {
          const uploaded: { key: string } = await api<{ key: string }>(
            `/api/candidates/${candidate.id}/reference-video`,
            {
              method: "POST",
              body: referenceVideo,
              headers: { "Content-Type": referenceVideo.type },
            },
          );
          videoKey = uploaded.key;
        }
        await api(`/api/candidates/${candidate.id}/prompt`, {
          json: {
            note,
            presetId,
            ...(isVideo ? { videoKey, videoUrl: videoKey ? undefined : videoLink.trim() || undefined } : {}),
          },
        });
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
        // In parallel: each file is a request of its own.
        const uploadOutcomes: PromiseSettledResult<FlowResult>[] = await Promise.allSettled(
          Array.from(files).map((file) => uploadMedia<FlowResult>(`/api/candidates/${candidate.id}/results`, file)),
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
              value3: errorMessage(failed[0]!.reason),
            }),
          );
        notify(tr(I18N_KEYS.ADDED_IMAGES_SAVED_JPEG));
      },
      notifyError,
    );

  // Ctrl+V paste images directly in Step 3 (e.g. Copy image from Google Flow).
  useEffect(() => {
    if (step !== 3) return;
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

  const savePrompt: () => void = () => {
    if (idea && prompt !== idea.prompt) void patchCandidate({ prompt });
  };
  const copyPrompt: (text: string, openFlow: boolean) => Promise<void> = async (text: string, openFlow: boolean) => {
    if (!openFlow) {
      await copy(text);
      notify(isVideo ? tr(I18N_KEYS.VIDEO_PROMPT_COPIED) : tr(I18N_KEYS.PROMPT_COPIED));
      return;
    }
    const copied: boolean = await copyAndOpenFlow(text);
    notify(tr(copied ? I18N_KEYS.PROMPT_COPIED_PASTE_GOOGLE : I18N_KEYS.OPENED_GOOGLE_FLOW_COPY));
    if (promptParts.length === 1) advance(3); // with several parts, the next one is copied from here
  };

  const generateImages: () => Promise<void> = () =>
    run(
      "generate",
      async () => {
        const size: { width?: number; height?: number } = imageSize === ORIGINAL_SIZE ? {} : parseImageSize(imageSize);
        // One image per request, one after the other: each is saved as soon as it is made.
        let made: number = 0;
        try {
          for (let i: number = 0; i < imageCount; i++) {
            await api<FlowResult>(`/api/candidates/${candidate.id}/generate-image`, {
              json: { prompt: promptParts[0], ...size, presetId, direction }, // of several parts, the first
            });
            made++;
          }
        } finally {
          if (made) await onChanged();
        }
        notify(made > 1 ? tr(I18N_KEYS.VALUE1_IMAGES_GENERATED, { value1: made }) : tr(I18N_KEYS.IMAGE_GENERATED));
      },
      notifyError,
    );

  /** The first frame is saved before the clip is made from it: it can be checked, and is not lost when the clip fails. */
  const generateVideo: () => Promise<void> = () =>
    run(
      "video",
      async () => {
        const frame: FlowResult = await api<FlowResult>(`/api/candidates/${candidate.id}/first-frame`, {
          json: { presetId, direction },
        });
        try {
          await api<FlowResult>(`/api/candidates/${candidate.id}/clip`, { json: { frameId: frame.id } });
        } finally {
          await onChanged();
        }
        notify(tr(I18N_KEYS.VIDEO_IS_READY));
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
        const [publication, results, allPublications, metrics] = await Promise.all([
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
        <IconButton
          disabled={!onPrev}
          onClick={onPrev ?? undefined}
          aria-label={tr(I18N_KEYS.PREVIOUS_POST_IDEA)}
          title={tr(I18N_KEYS.PREVIOUS_K)}
        >
          <Icon name="chevron-left" size={18} />
        </IconButton>
        <span className={joinClasses(classes.small, classes.muted)}>{position}</span>
        <IconButton
          disabled={!onNext}
          onClick={onNext ?? undefined}
          aria-label={tr(I18N_KEYS.NEXT_POST_IDEA)}
          title={tr(I18N_KEYS.NEXT_J)}
        >
          <Icon name="chevron-right" size={18} />
        </IconButton>
        <Steps stage={stage} current={step} latest={latest} onStep={setStep} />
        <div className={classes.grow} />
        <span className={joinClasses(classes.small, classes.muted, classes.keys)}>
          {tr(I18N_KEYS.SHORTCUTS_1_4_STEPS)}
        </span>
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
                {references.map((item, index) => (
                  <Button
                    key={index}
                    className={classes.referenceThumb}
                    aria-label={item.label}
                    aria-pressed={index === candidate.mediaIndex}
                    disabled={!chooseReference}
                    onClick={() => chooseReference?.onChoose(index)}
                  >
                    <MediaPoster key={item.url ?? item.thumbnailUrl} item={item} />
                    {candidate.ideas[index] && (
                      <span className={classes.tick} title={tr(I18N_KEYS.HAS_A_PROMPT)}>
                        ✓
                      </span>
                    )}
                  </Button>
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
          {candidate.error && !working && <StatusMessage tone="error">{candidate.error}</StatusMessage>}

          {step === 1 && (
            <>
              <h2>
                ① {isVideo ? tr(I18N_KEYS.VIDEO_PROMPT) : tr(I18N_KEYS.PROMPT)} {tr(I18N_KEYS.FOR)}{" "}
                {tr(isVideo ? I18N_KEYS.VIDEO_LOWERCASE : I18N_KEYS.IMAGE_LOWERCASE)} {candidate.mediaIndex + 1}
              </h2>
              {isVideo && <p className={joinClasses(classes.small, classes.muted)}>{tr(I18N_KEYS.AI_WATCHES_REEL)}</p>}
              {isVideo && !working && (
                <ReferenceVideo
                  file={referenceVideo}
                  shared={!!candidate.media[candidate.mediaIndex]?.url}
                  downloads={status?.features?.videoDownload === true && candidate.media.length === 1}
                  writtenFrom={idea?.brief.writtenFrom}
                  link={videoLink}
                  onFile={chooseReferenceVideo}
                  onLink={setVideoLink}
                />
              )}
              {working ? (
                <Working
                  hint={isVideo ? tr(I18N_KEYS.VIDEO_TAKES_LONGER) : tr(I18N_KEYS.USUALLY_2_10_S)}
                  steps={[
                    [
                      isVideo
                        ? tr(I18N_KEYS.GETTING_THE_REEL)
                        : tr(I18N_KEYS.GETTING_IMAGE_ORIGINAL_POST, { value1: candidate.mediaIndex + 1 }),
                      2.5,
                    ],
                    [tr(I18N_KEYS.AI_WRITING_PROMPT_CAPTION), 30],
                  ]}
                />
              ) : idea ? (
                <>
                  {isVideo ? (
                    <PromptParts
                      prompt={prompt}
                      brief={idea.brief}
                      onChange={setPrompt}
                      onSave={savePrompt}
                      onCopy={(text, openFlow) => void copyPrompt(text, openFlow)}
                    />
                  ) : (
                    <>
                      <textarea
                        rows={12}
                        value={prompt}
                        aria-label={tr(I18N_KEYS.FLOW_PROMPT)}
                        onChange={(event) => setPrompt(event.target.value)}
                        onBlur={savePrompt}
                      />
                      <div className={classes.row}>
                        <Button variant="primary" onClick={() => void copyPrompt(prompt, true)}>
                          {tr(I18N_KEYS.COPY_OPEN_FLOW)}
                        </Button>
                        <Button onClick={() => void copyPrompt(prompt, false)}>{tr(I18N_KEYS.COPY_PROMPT)}</Button>
                      </div>
                    </>
                  )}
                  <div className={classes.row}>
                    <div className={classes.grow} />
                    <Button onClick={() => advance(2)}>{tr(I18N_KEYS.NEXT_GENERATE)}</Button>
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
              {presets.length > 0 && !working && (
                <div className={classes.col}>
                  <span className={joinClasses(classes.small, classes.muted)}>
                    {tr(I18N_KEYS.WITHOUT_STYLE_PRESET_RESULT)}
                  </span>
                  <PresetPicker presets={presets} value={presetId} onChange={setPresetId} />
                </div>
              )}
              <FeatureNotice status={status} feature="text-ai" go={leaveTo} />
              <div className={classes.row}>
                <input
                  className={classes.grow}
                  disabled={working}
                  placeholder={tr(I18N_KEYS.OPTIONAL_NOTE_AI_E)}
                  value={note}
                  onChange={(event) => setNote(event.target.value)}
                />
                <Button
                  className={idea ? "" : classes.primary}
                  disabled={!!busy || !featureReady(status, "text-ai")}
                  onClick={writePrompt}
                >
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
                <h2 style={{ margin: 0 }}>{tr(I18N_KEYS.NUMBER_2_GENERATE_IMAGE)}</h2>
                <span className={classes.grow} />
                <NativeSelect<string>
                  aria-label={tr(I18N_KEYS.IMAGE_SIZE)}
                  disabled={busy === "generate"}
                  value={imageSize}
                  onChange={setImageSize}
                  options={[{ value: ORIGINAL_SIZE, label: tr(I18N_KEYS.SAME_SHAPE_ORIGINAL) }, ...IMAGE_SIZES]}
                />
                <NativeSelect<number>
                  aria-label={tr(I18N_KEYS.NUMBER_OF_IMAGES)}
                  disabled={busy === "generate"}
                  value={imageCount}
                  onChange={setImageCount}
                  options={[1, 2, 3, 4].map((count) => ({ value: count, label: "×" + count }))}
                />
              </div>
              {library && (
                <div className={classes.row}>
                  <span
                    className={joinClasses(
                      classes.small,
                      library.generation.references ? classes.muted : classes.errorText,
                    )}
                  >
                    {library.generation.references > 0
                      ? tr(I18N_KEYS.REFERENCE_IMAGES_SENT_PROMPT, { value1: library.generation.references })
                      : tr(I18N_KEYS.NO_REFERENCE_IMAGE_PINNED)}
                  </span>
                  <Button variant="link" onClick={() => leaveTo("persona")}>
                    {tr(I18N_KEYS.EDIT_CHARACTER_AND_PRESETS)}
                  </Button>
                </div>
              )}
              <FeatureNotice status={status} feature="image-ai" go={leaveTo} />
              {presets.length > 0 && <PresetPicker presets={presets} value={presetId} onChange={setPresetId} />}
              {!idea ? (
                <p className={joinClasses(classes.small, classes.muted)}>{tr(I18N_KEYS.TIP_WRITE_PROMPT_FIRST)}</p>
              ) : (
                <>
                  <textarea
                    rows={10}
                    value={promptParts[0]}
                    aria-label={tr(I18N_KEYS.FLOW_PROMPT)}
                    onChange={(event) => setPrompt(joinPrompt([event.target.value, ...promptParts.slice(1)]))}
                    onBlur={savePrompt}
                  />
                  <input
                    disabled={busy === "generate"}
                    value={direction}
                    maxLength={600}
                    placeholder={tr(I18N_KEYS.EXTRA_DIRECTION_PICTURE_OPTIONAL)}
                    onChange={(event) => setDirection(event.target.value)}
                  />
                </>
              )}
              {isVideo && <FeatureNotice status={status} feature="video-ai" go={leaveTo} />}
              {busy === "generate" ? (
                <Working hint={tr(I18N_KEYS.USUALLY_2_10_S)} steps={[[tr(I18N_KEYS.GENERATE_IMAGE), 30]]} />
              ) : busy === "video" ? (
                <Working
                  hint={tr(I18N_KEYS.CLIP_TAKES_MINUTES)}
                  steps={[
                    [tr(I18N_KEYS.MAKING_FIRST_FRAME), 20],
                    [tr(I18N_KEYS.STEP_MAKING_CLIP), 180],
                  ]}
                />
              ) : (
                <div className={classes.row}>
                  {idea && (
                    <Button
                      variant="primary"
                      disabled={!!busy || !featureReady(status, "image-ai")}
                      onClick={() => void generateImages()}
                    >
                      {tr(I18N_KEYS.GENERATE_IMAGE)}
                    </Button>
                  )}
                  {idea && isVideo && (
                    <Button
                      disabled={!!busy || !featureReady(status, "image-ai") || !featureReady(status, "video-ai")}
                      onClick={() => void generateVideo()}
                    >
                      {tr(I18N_KEYS.GENERATE_VIDEO)}
                    </Button>
                  )}
                  <div className={classes.grow} />
                  <Button onClick={() => advance(3)}>{tr(I18N_KEYS.NEXT_FLOW_IMAGES)}</Button>
                </div>
              )}
              {candidate.results.length > 0 && (
                <InfiniteList items={candidate.results} className={classes.results}>
                  {(result, index) => (
                    <figure key={result.id} className={joinClasses(classes.result, classes[result.status])}>
                      <MediaThumbnail items={results} index={index} />
                      <figcaption>
                        <Button type="button" onClick={() => setReview(result.id)}>
                          {tr(I18N_KEYS.COMPARE_WITH_REFERENCE)}
                        </Button>
                      </figcaption>
                    </figure>
                  )}
                </InfiniteList>
              )}
            </>
          )}

          {step === 3 && (
            <>
              <div className={classes.row}>
                <h2 style={{ margin: 0 }}>{tr(I18N_KEYS.NUMBER_3_FLOW_IMAGES)}</h2>
                <span className={classes.grow} />
                {idea &&
                  promptParts.map((text, index) => (
                    <Button key={index} type="button" onClick={() => void copyPrompt(text, false)}>
                      {promptParts.length > 1
                        ? tr(I18N_KEYS.COPY_PART, { value1: index + 1 })
                        : tr(I18N_KEYS.COPY_PROMPT)}
                    </Button>
                  ))}
                <ButtonLink href={FLOW_URL} target="_blank" rel="noreferrer">
                  {tr(I18N_KEYS.OPEN_GOOGLE_FLOW_EXTERNAL)}
                </ButtonLink>
              </div>
              {!idea && (
                <p className={joinClasses(classes.small, classes.muted)}>{tr(I18N_KEYS.TIP_WRITE_PROMPT_FIRST)}</p>
              )}
              {promptParts.length > 1 && (
                <p className={joinClasses(classes.small, classes.muted)}>{tr(I18N_KEYS.JOIN_PARTS_HINT)}</p>
              )}
              <DropZone busy={busy === "upload"} onFiles={upload} />
              {candidate.results.length > 0 && (
                <InfiniteList items={candidate.results} className={classes.results}>
                  {(result, index) => (
                    <figure key={result.id} className={joinClasses(classes.result, classes[result.status])}>
                      <MediaThumbnail items={results} index={index} />
                      {inPost.has(result.id) && (
                        <span className={joinClasses(classes.inPost, classes.statusLabel)}>
                          {tr(I18N_KEYS.IN_A_POST_LOWERCASE)}
                        </span>
                      )}
                      <figcaption>
                        <div className={classes.resultMeta}>
                          <span>
                            {result.mediaIndex !== null && mediaCount > 1
                              ? tr(I18N_KEYS.FROM_IMAGE) + " " + (result.mediaIndex + 1)
                              : tr(I18N_KEYS.FLOW_RESULT_VALUE1, { value1: index + 1 })}
                          </span>
                          {result.width && result.height ? (
                            <span>
                              {result.width} × {result.height}
                            </span>
                          ) : null}
                        </div>
                        {!shapeOk(result) && (
                          <small className={classes.shape}>{tr(I18N_KEYS.INSTAGRAM_NEEDS_4_5)}</small>
                        )}
                        <div className={classes.resultDecision}>
                          <ResultButtons
                            r={result}
                            busy={busy === result.id}
                            inPost={inPost.has(result.id)}
                            onStatus={(status) => setStatus(result.id, status)}
                            onRemove={() => removeResult(result.id)}
                          />
                        </div>
                        <div className={classes.resultTools}>
                          <Button
                            type="button"
                            title={tr(I18N_KEYS.COMPARE_WITH_REFERENCE)}
                            onClick={() => setReview(result.id)}
                          >
                            {tr(I18N_KEYS.COMPARE)}
                          </Button>
                        </div>
                        {renderWatermark?.({
                          resultId: result.id,
                          file: result.file,
                          disabled: !!busy,
                          onAccepted: onChanged,
                        })}
                      </figcaption>
                    </figure>
                  )}
                </InfiniteList>
              )}
              {approvedResults.length > 0 && (
                <div className={classes.row}>
                  <div className={classes.grow} />
                  <Button variant="primary" onClick={() => advance(4)}>
                    {tr(I18N_KEYS.NEXT_POST)}
                  </Button>
                </div>
              )}
            </>
          )}

          {step === 4 && (
            <>
              <h2>{tr(I18N_KEYS.NUMBER_4_POST)}</h2>
              {approvedResults.length === 0 ? (
                <p className={classes.muted}>{tr(I18N_KEYS.NO_APPROVED_IMAGE_YET)}</p>
              ) : (
                <>
                  <InfiniteList items={approvedResults} className={classes.results}>
                    {(result, index) => (
                      <figure key={result.id} className={joinClasses(classes.result, classes.good)}>
                        <MediaThumbnail items={approved} index={index} />
                        {inPost.has(result.id) && (
                          <span className={joinClasses(classes.inPost, classes.statusLabel)}>
                            {tr(I18N_KEYS.IN_A_POST_LOWERCASE)}
                          </span>
                        )}
                      </figure>
                    )}
                  </InfiniteList>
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
          status={status}
          go={leaveTo}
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
