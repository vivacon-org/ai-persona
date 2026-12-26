import classes from "@/shared/styles/classes";
import { joinClasses } from "@/shared/styles/join-classes";
import { I18N_KEYS, tr } from "@/shared/i18n";
import { IconButton } from "./icon-button";
import { Icon } from "./icons";
import { MediaThumbnail } from "./media-thumbnail";
import { postPreviews } from "@/shared/utils";
import type { MediaItem } from "@/shared/types";
import type { JSX } from "react";

export function MediaViewer({
  media,
  permalink,
  postId,
  index,
  onIndex,
}: {
  media: MediaItem[];
  permalink: string;
  postId: string;
  index: number;
  onIndex: (index: number) => void;
}): JSX.Element {
  const item: MediaItem | undefined = media[index];
  if (!item) return <div className={joinClasses(classes.media, classes.empty)}>{tr(I18N_KEYS.NO_PREVIEW)}</div>;
  return (
    <div className={classes.media}>
      <MediaThumbnail items={postPreviews(media, permalink, postId)} index={index} fixedSize />
      {media.length > 1 && (
        <>
          <IconButton
            size="sm"
            overlay
            className={joinClasses(classes.mediaNav, classes.prev)}
            aria-label={tr(I18N_KEYS.PREVIOUS_MEDIA_ON_CARD)}
            onClick={() => onIndex((index - 1 + media.length) % media.length)}
          >
            <Icon name="chevron-left" size={16} />
          </IconButton>
          <IconButton
            size="sm"
            overlay
            className={joinClasses(classes.mediaNav, classes.next)}
            aria-label={tr(I18N_KEYS.NEXT_MEDIA_ON_CARD)}
            onClick={() => onIndex((index + 1) % media.length)}
          >
            <Icon name="chevron-right" size={16} />
          </IconButton>
          <div className={classes.counter}>
            {index + 1}/{media.length}
          </div>
        </>
      )}
    </div>
  );
}
