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
  primary = false,
}: {
  items: readonly PreviewMedia[];
  label: string;
  index?: number;
  primary?: boolean;
}): JSX.Element {
  const cover = items[index] ?? items[0];
  return (
    <div className={classes.mediaLayer} role="group" aria-label={label}>
      <div className={classes.mediaFace}>
        {cover ? (
          <MediaPoster key={cover.url ?? cover.thumbnailUrl} item={cover} />
        ) : (
          <span className={classes.emptyMedia} aria-hidden="true" />
        )}
        <div className={classes.layerHeader}>
          <span className={primary ? classes.primaryLabel : undefined}>{label}</span>
          {!cover ? (
            <span>{tr(I18N_KEYS.EMPTY)}</span>
          ) : (
            items.length > 1 && (
              <span>
                <Icon name="media-stack" size={14} />
                {items.length}
              </span>
            )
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
  const followingLayer = (
    <MediaLayer key="following" items={following} index={followingIndex} label={tr(I18N_KEYS.FOLLOWING_MEDIA)} />
  );
  const currentLayer = <MediaLayer key="current" items={current} label={tr(I18N_KEYS.CURRENT_MEDIA)} primary />;
  return (
    <div className={joinClasses(classes.media, classes.postMediaStack)}>
      {current.length > 0 ? [followingLayer, currentLayer] : [currentLayer, followingLayer]}
    </div>
  );
}
