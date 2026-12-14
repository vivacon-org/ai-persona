import { I18N_KEYS, tr } from "@/shared/i18n";
import type { State } from "@/shared/types";
import { useEffect, useRef, useState } from "react";
import type { WatermarkItemView } from "../types";

function clock(seconds: number): string {
  const wholeSeconds: number = Number.isFinite(seconds) && seconds > 0 ? Math.floor(seconds) : 0;
  return `${Math.floor(wholeSeconds / 60)}:${String(wholeSeconds % 60).padStart(2, "0")}`;
}

type Props = {
  endpoint: string;
  item: WatermarkItemView;
  onClose: () => void;
};

/** Before / After comparison modal: synchronized video comparison for videos, side-by-side comparison for images. */
export function PreviewModal({ endpoint, item, onClose }: Props) {
  const beforeUrl: string = `${endpoint}/media/${encodeURIComponent(item.id)}/before`;
  const afterUrl: string = `${endpoint}/media/${encodeURIComponent(item.id)}/after`;
  const downloadUrl: string = `${afterUrl}?download=1`;
  const outName: string = item.result?.name ?? item.media.name;

  useEffect(() => {
    const onKey: (event: KeyboardEvent) => void = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div
      className="modal-bg"
      role="dialog"
      aria-modal="true"
      aria-labelledby="wm-preview-title"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="modal wide">
        <header className="bar">
          <h2 id="wm-preview-title">
            {tr(I18N_KEYS.BEFORE_AFTER)} {outName}
          </h2>
          <span className="grow" />
          <a className="button primary" href={downloadUrl} download={outName}>
            {tr(I18N_KEYS.DOWNLOAD)}
          </a>
          <button type="button" className="close" aria-label={tr(I18N_KEYS.CLOSE_PREVIEW)} onClick={onClose}>
            ✕
          </button>
        </header>
        {item.media.kind === "video" ? (
          <VideoCompare beforeUrl={beforeUrl} afterUrl={afterUrl} />
        ) : (
          <div className="compare modal-scroll">
            <figure>
              <figcaption className="small muted">
                <b>{tr(I18N_KEYS.BEFORE)}</b>
              </figcaption>
              <img src={beforeUrl} alt={tr(I18N_KEYS.ORIGINAL_IMAGE_BEFORE_WATERMARK)} />
            </figure>
            <figure>
              <figcaption className="small muted">
                <b>{tr(I18N_KEYS.AFTER)}</b>
              </figcaption>
              <img src={afterUrl} alt={tr(I18N_KEYS.CLEANED_IMAGE_AFTER_WATERMARK)} />
            </figure>
          </div>
        )}
      </div>
    </div>
  );
}

function VideoCompare({ beforeUrl, afterUrl }: { beforeUrl: string; afterUrl: string }) {
  const beforeRef: import("react").RefObject<HTMLVideoElement | null> = useRef<HTMLVideoElement>(null);
  const afterRef: import("react").RefObject<HTMLVideoElement | null> = useRef<HTMLVideoElement>(null);
  const wantsRef: import("react").RefObject<boolean> = useRef(true);
  const [playing, setPlaying]: State<boolean> = useState(true);
  const [sound, setSound]: State<boolean> = useState(false);
  const [time, setTime]: State<number> = useState(0);
  const [end, setEnd]: State<number> = useState(0);
  const [note, setNote]: State<string> = useState("");

  useEffect(() => {
    let raf: number = 0;
    const before: HTMLVideoElement | null = beforeRef.current;
    const after: HTMLVideoElement | null = afterRef.current;
    if (!before || !after) return;

    const getEnd: () => number = () => {
      const minDuration: number = Math.min(before.duration, after.duration);
      return Number.isFinite(minDuration) && minDuration > 0 ? minDuration : 0;
    };
    const pauseBoth: () => void = () => {
      before.pause();
      after.pause();
      before.playbackRate = 1;
    };

    const tick: () => void = () => {
      const dur: number = getEnd();
      setEnd(dur);
      setTime(Math.min(after.currentTime, dur || after.currentTime));
      if (wantsRef.current && dur && after.currentTime >= dur) {
        wantsRef.current = false;
        setPlaying(false);
        pauseBoth();
      } else if (wantsRef.current && dur) {
        const buffering: boolean = [before, after].some(
          (video) => video.seeking || video.readyState < (dur - video.currentTime < 0.12 ? 2 : 3),
        );
        if (buffering) {
          pauseBoth();
        } else {
          const drift: number = after.currentTime - before.currentTime;
          if (Math.abs(drift) > 0.2) {
            pauseBoth();
            before.currentTime = after.currentTime;
          } else {
            before.playbackRate = Math.abs(drift) < 0.025 ? 1 : 1 + Math.sign(drift) * 0.08;
            for (const video of [before, after]) {
              if (video.paused) {
                video.play().catch((error) => {
                  if (error?.name === "AbortError" || !wantsRef.current) return;
                  wantsRef.current = false;
                  setPlaying(false);
                  setNote(tr(I18N_KEYS.PRESS_PLAY_START_BOTH));
                });
              }
            }
          }
        }
      }
      raf = requestAnimationFrame(tick);
    };

    const onEnded: () => void = () => {
      wantsRef.current = false;
      setPlaying(false);
      pauseBoth();
    };
    before.addEventListener("ended", onEnded);
    after.addEventListener("ended", onEnded);
    raf = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(raf);
      before.removeEventListener("ended", onEnded);
      after.removeEventListener("ended", onEnded);
      pauseBoth();
    };
  }, [beforeUrl, afterUrl]);

  const togglePlay: () => void = () => {
    const before: HTMLVideoElement | null = beforeRef.current;
    const after: HTMLVideoElement | null = afterRef.current;
    if (!before || !after) return;
    if (wantsRef.current) {
      wantsRef.current = false;
      setPlaying(false);
      before.pause();
      after.pause();
      return;
    }
    setNote("");
    if (end && after.currentTime >= end) {
      before.currentTime = 0;
      after.currentTime = 0;
    }
    wantsRef.current = true;
    setPlaying(true);
    void before.play().catch(() => {});
    void after.play().catch(() => {});
  };

  const seekBoth: (seconds: number) => void = (seconds: number) => {
    const before: HTMLVideoElement | null = beforeRef.current;
    const after: HTMLVideoElement | null = afterRef.current;
    if (!before || !after) return;
    before.pause();
    after.pause();
    before.currentTime = seconds;
    after.currentTime = seconds;
    setTime(seconds);
  };

  const toggleSound: () => void = () => {
    const after: HTMLVideoElement | null = afterRef.current;
    if (!after) return;
    const next: boolean = !sound;
    after.muted = !next;
    setSound(next);
  };

  return (
    <div className="col modal-scroll" style={{ gap: 14 }}>
      <div className="wm-video-compare">
        <figure>
          <figcaption className="small muted">
            <b>{tr(I18N_KEYS.BEFORE)}</b>
          </figcaption>
          <video ref={beforeRef} src={beforeUrl} muted playsInline preload="metadata" />
        </figure>
        <figure>
          <figcaption className="small muted">
            <b>{tr(I18N_KEYS.AFTER)}</b>
          </figcaption>
          <video ref={afterRef} src={afterUrl} muted={!sound} playsInline preload="metadata" />
        </figure>
      </div>
      <div className="row wm-video-controls">
        <button type="button" onClick={togglePlay}>
          {playing ? tr(I18N_KEYS.PAUSE) : tr(I18N_KEYS.PLAY)}
        </button>
        <input
          type="range"
          className="grow"
          min={0}
          max={end || 0}
          step={0.01}
          value={time}
          disabled={!end}
          aria-label={tr(I18N_KEYS.SEEK_BOTH_VIDEOS)}
          onChange={(event) => seekBoth(Number(event.target.value))}
        />
        <span className="small muted nowrap">
          {clock(time)} / {clock(end)}
        </span>
        <button type="button" aria-pressed={sound} onClick={toggleSound}>
          {sound ? tr(I18N_KEYS.MUTE_SOUND) : tr(I18N_KEYS.OPEN_SOUND)}
        </button>
      </div>
      {note && (
        <p className="small muted" style={{ margin: 0 }}>
          {note}
        </p>
      )}
    </div>
  );
}
