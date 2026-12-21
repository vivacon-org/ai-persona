import classes from "@/shared/styles/classes";
import { I18N_KEYS, tr } from "@/shared/i18n";
import type { State, PreviewMedia } from "@/shared/types";
import { useState, type JSX } from "react";

export function PopupMedia({ item }: { item: PreviewMedia }): JSX.Element {
  const [videoFailed, setVideoFailed]: State<boolean> = useState(false);
  const [imageFailed, setImageFailed]: State<boolean> = useState(false);
  const { type, url, thumbnailUrl, label, originalUrl }: PreviewMedia = item;
  if (!videoFailed && type === "VIDEO" && url) {
    return (
      <video
        src={url}
        poster={thumbnailUrl ?? undefined}
        controls
        muted
        playsInline
        preload="metadata"
        aria-label={label}
        onError={() => setVideoFailed(true)}
      />
    );
  }
  const photo: string | null = type === "VIDEO" ? thumbnailUrl : (url ?? thumbnailUrl);
  return (
    <div className={classes.mediaPopupFallback}>
      {!imageFailed && photo ? (
        <img src={photo} alt={label} referrerPolicy="no-referrer" onError={() => setImageFailed(true)} />
      ) : (
        <p>{tr(I18N_KEYS.MEDIA_UNAVAILABLE)}</p>
      )}
      {originalUrl && (type === "VIDEO" || imageFailed || !photo) && (
        <a className={classes.button} href={originalUrl} target="_blank" rel="noreferrer">
          {tr(I18N_KEYS.OPEN_ORIGINAL)}
        </a>
      )}
    </div>
  );
}
