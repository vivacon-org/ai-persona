import classes from "@/features/autopilot/styles/classes";
import type { FlowResult } from "@/features/studio";
import { MediaThumbnail } from "@/shared/components";
import { I18N_KEYS, tr } from "@/shared/i18n";
import type { PreviewMedia } from "@/shared/types";
import { resultPreview } from "@/shared/utils";
import type { JSX, ReactNode } from "react";

/** The pictures and clips of a post: the first one large, the other slides of a carousel small below it. */
export function PostPictures({
  results,
  label,
  empty,
}: {
  results: readonly FlowResult[];
  label: string;
  empty: ReactNode;
}): JSX.Element {
  const items: PreviewMedia[] = results.map(({ file }, place) =>
    resultPreview(file, results.length > 1 ? tr(I18N_KEYS.SLIDE_VALUE1, { value1: place + 1 }) : label),
  );
  return (
    <div className={classes.runMedia}>
      {items.length ? <MediaThumbnail items={items} index={0} /> : <div className={classes.runEmpty}>{empty}</div>}
      {items.length > 1 && (
        <div className={classes.runSlides}>
          {results.slice(1).map(({ id }, place) => (
            <MediaThumbnail key={id} items={items} index={place + 1} />
          ))}
        </div>
      )}
    </div>
  );
}
