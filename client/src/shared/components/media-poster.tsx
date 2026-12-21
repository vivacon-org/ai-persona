import classes from "@/shared/styles/classes";
import { I18N_KEYS, tr } from "@/shared/i18n";
import type { State, PreviewMedia } from "@/shared/types";
import { useState, type JSX } from "react";

export function MediaPoster({ item }: { item: PreviewMedia }): JSX.Element {
  const [failed, setFailed]: State<boolean> = useState(false);
  const poster: string | null = item.type === "VIDEO" ? item.thumbnailUrl : (item.url ?? item.thumbnailUrl);
  return (
    <span className={classes.mediaPoster}>
      {!failed && poster ? (
        <img src={poster} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setFailed(true)} />
      ) : !failed && item.type === "VIDEO" && item.url ? (
        <video src={item.url} muted playsInline preload="metadata" onError={() => setFailed(true)} />
      ) : (
        <span className={classes.expired}>{tr(I18N_KEYS.NO_PREVIEW)}</span>
      )}
      {item.type === "VIDEO" && (
        <span className={classes.mediaPlay} aria-hidden="true">
          ▶
        </span>
      )}
    </span>
  );
}
