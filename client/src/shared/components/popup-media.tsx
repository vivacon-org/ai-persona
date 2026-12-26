import classes from "@/shared/styles/classes";
import { api } from "@/shared/api";
import { I18N_KEYS, tr } from "@/shared/i18n";
import type { State, PreviewMedia } from "@/shared/types";
import { useEffect, useState, type JSX } from "react";
import { ButtonLink } from "./button";

/** One picture or video, large. A video that came with a cover only, or whose link expired, is looked up once. */
export function PopupMedia({ item }: { item: PreviewMedia }): JSX.Element {
  const { type, url, thumbnailUrl, label, originalUrl, postId }: PreviewMedia = item;
  const [source, setSource]: State<string | null> = useState(url);
  const [lookup, setLookup]: State<"none" | "running" | "done" | "failed"> = useState<
    "none" | "running" | "done" | "failed"
  >(type === "VIDEO" && !url && postId ? "running" : "none");
  const [imageFailed, setImageFailed]: State<boolean> = useState(false);
  useEffect(() => {
    if (lookup !== "running" || !postId) return;
    let closed: boolean = false;
    api<{ url: string }>(`/api/trends/${encodeURIComponent(postId)}/video`)
      .then((found) => {
        if (closed) return;
        setSource(found.url);
        setLookup("done");
      })
      .catch(() => !closed && setLookup("failed"));
    return () => {
      closed = true;
    };
  }, [lookup, postId]);

  if (type === "VIDEO" && source) {
    return (
      <video
        key={source}
        src={source}
        poster={thumbnailUrl ?? undefined}
        controls
        muted
        playsInline
        preload="metadata"
        aria-label={label}
        onError={() => {
          setSource(null);
          setLookup(lookup === "none" && postId ? "running" : "failed");
        }}
      />
    );
  }
  const photo: string | null = type === "VIDEO" ? thumbnailUrl : (url ?? thumbnailUrl);
  return (
    <div className={classes.mediaPopupFallback}>
      {!imageFailed && photo ? (
        <img src={photo} alt={label} referrerPolicy="no-referrer" onError={() => setImageFailed(true)} />
      ) : (
        lookup !== "running" && <p>{tr(I18N_KEYS.MEDIA_UNAVAILABLE)}</p>
      )}
      {lookup === "running" && <p role="status">{tr(I18N_KEYS.LOADING_THE_VIDEO)}</p>}
      {lookup === "failed" && !!postId && <p role="status">{tr(I18N_KEYS.VIDEO_NOT_SHOWN_HERE)}</p>}
      {originalUrl && (type === "VIDEO" || imageFailed || !photo) && (
        <ButtonLink href={originalUrl} target="_blank" rel="noreferrer">
          {tr(I18N_KEYS.OPEN_ORIGINAL)}
        </ButtonLink>
      )}
    </div>
  );
}
