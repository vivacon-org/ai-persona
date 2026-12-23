import type { JSX } from "react";
import { I18N_KEYS, tr } from "@/shared/i18n";
import classes from "@/features/studio/styles/classes";
import { joinClasses } from "@/shared/styles/join-classes";
import type { PreviewMedia } from "@/shared/types";
import { Icon, MediaPoster } from "@/shared/components";

function MediaLayer({
  items,
  label,
  index = 0,
}: {
  items: readonly PreviewMedia[];
  label: string;
  index?: number;
}): JSX.Element {
  const cover: PreviewMedia | undefined = items[index] ?? items[0];
  return (
    <div className={classes.mediaLayer} role="group" aria-label={label}>
      <div className={classes.mediaFace}>
        {cover ? (
          <MediaPoster key={cover.url ?? cover.thumbnailUrl} item={cover} />
        ) : (
          <span className={classes.emptyMedia}>{tr(I18N_KEYS.EMPTY)}</span>
        )}
        <div className={classes.layerHeader}>
          <span>{label}</span>
          {items.length > 1 && (
            <span>
              <Icon name="media-stack" size={14} />
              {items.length}
            </span>
          )}
        </div>
      </div>
    </div>
  );
}

export function StudioMediaStack({
  following,
  current,
  followingIndex = 0,
}: {
  following: readonly PreviewMedia[];
  current: readonly PreviewMedia[];
  followingIndex?: number;
}): JSX.Element {
  return (
    <div className={joinClasses(classes.media, classes.postMediaStack)}>
      <MediaLayer items={following} index={followingIndex} label={tr(I18N_KEYS.FOLLOWING_MEDIA)} />
      <MediaLayer items={current} label={tr(I18N_KEYS.CURRENT_MEDIA)} />
    </div>
  );
}
