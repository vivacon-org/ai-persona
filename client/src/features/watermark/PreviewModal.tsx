import { useEffect, useRef, useState } from "react";
import type { WatermarkItemView } from "./types";

function clock(seconds: number): string {
  const wholeSeconds = Number.isFinite(seconds) && seconds > 0 ? Math.floor(seconds) : 0;
  return `${Math.floor(wholeSeconds / 60)}:${String(wholeSeconds % 60).padStart(2, "0")}`;
}

interface Props {
  endpoint: string;
  item: WatermarkItemView;
  onClose: () => void;
}

/** Before / After comparison modal: synchronized video comparison for videos, side-by-side comparison for images. */
export function PreviewModal({ endpoint, item, onClose }: Props) {
  const beforeUrl = `${endpoint}/media/${encodeURIComponent(item.id)}/before`;
  const afterUrl = `${endpoint}/media/${encodeURIComponent(item.id)}/after`;
  const downloadUrl = `${afterUrl}?download=1`;
  const outName = item.result?.name ?? item.media.name;

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="modal-bg" role="dialog" aria-modal="true" aria-labelledby="wm-preview-title" onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <div className="modal wide">
        <header className="bar">
          <h2 id="wm-preview-title">Before &amp; After — {outName}</h2>
          <span className="grow" />
          <a className="button primary" href={downloadUrl} download={outName}>Download ↓</a>
          <button type="button" className="close" aria-label="Close preview" onClick={onClose}>✕</button>
        </header>
        {item.media.kind === "video" ? (
          <VideoCompare beforeUrl={beforeUrl} afterUrl={afterUrl} />
        ) : (
          <div className="compare modal-scroll">
            <figure>
              <figcaption className="small muted"><b>Before</b></figcaption>
              <img src={beforeUrl} alt="Original image before watermark removal" />
            </figure>
            <figure>
              <figcaption className="small muted"><b>After</b></figcaption>
              <img src={afterUrl} alt="Cleaned image after watermark removal" />
            </figure>
          </div>
        )}
      </div>
    </div>
  );
}

function VideoCompare({ beforeUrl, afterUrl }: { beforeUrl: string; afterUrl: string }) {
  const beforeRef = useRef<HTMLVideoElement>(null);
  const afterRef = useRef<HTMLVideoElement>(null);
  const wantsRef = useRef(true);
  const [playing, setPlaying] = useState(true);
  const [sound, setSound] = useState(false);
  const [time, setTime] = useState(0);
  const [end, setEnd] = useState(0);
  const [note, setNote] = useState("");

  useEffect(() => {
    let raf = 0;
    const before = beforeRef.current;
    const after = afterRef.current;
    if (!before || !after) return;

    const getEnd = () => {
      const minDuration = Math.min(before.duration, after.duration);
      return Number.isFinite(minDuration) && minDuration > 0 ? minDuration : 0;
    };
    const pauseBoth = () => {
      before.pause();
      after.pause();
      before.playbackRate = 1;
    };

    const tick = () => {
      const dur = getEnd();
      setEnd(dur);
      setTime(Math.min(after.currentTime, dur || after.currentTime));
      if (wantsRef.current && dur && after.currentTime >= dur) {
        wantsRef.current = false;
        setPlaying(false);
        pauseBoth();
      } else if (wantsRef.current && dur) {
        const buffering = [before, after].some((video) => video.seeking || video.readyState < (dur - video.currentTime < 0.12 ? 2 : 3));
        if (buffering) {
          pauseBoth();
        } else {
          const drift = after.currentTime - before.currentTime;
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
                  setNote("Press Play to start both videos.");
                });
              }
            }
          }
        }
      }
      raf = requestAnimationFrame(tick);
    };

    const onEnded = () => {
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

  const togglePlay = () => {
    const before = beforeRef.current;
    const after = afterRef.current;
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

  const seekBoth = (seconds: number) => {
    const before = beforeRef.current;
    const after = afterRef.current;
    if (!before || !after) return;
    before.pause();
    after.pause();
    before.currentTime = seconds;
    after.currentTime = seconds;
    setTime(seconds);
  };

  const toggleSound = () => {
    const after = afterRef.current;
    if (!after) return;
    const next = !sound;
    after.muted = !next;
    setSound(next);
  };

  return (
    <div className="col modal-scroll" style={{ gap: 14 }}>
      <div className="wm-video-compare">
        <figure>
          <figcaption className="small muted"><b>Before</b></figcaption>
          <video ref={beforeRef} src={beforeUrl} muted playsInline preload="metadata" />
        </figure>
        <figure>
          <figcaption className="small muted"><b>After</b></figcaption>
          <video ref={afterRef} src={afterUrl} muted={!sound} playsInline preload="metadata" />
        </figure>
      </div>
      <div className="row wm-video-controls">
        <button type="button" onClick={togglePlay}>{playing ? "Pause" : "Play"}</button>
        <input
          type="range"
          className="grow"
          min={0}
          max={end || 0}
          step={0.01}
          value={time}
          disabled={!end}
          aria-label="Seek both videos"
          onChange={(event) => seekBoth(Number(event.target.value))}
        />
        <span className="small muted nowrap">{clock(time)} / {clock(end)}</span>
        <button type="button" aria-pressed={sound} onClick={toggleSound}>
          {sound ? "Mute sound" : "Open sound"}
        </button>
      </div>
      {note && <p className="small muted" style={{ margin: 0 }}>{note}</p>}
    </div>
  );
}
