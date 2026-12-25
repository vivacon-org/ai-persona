import classes from "@/features/studio/styles/classes";
import type { Brief } from "@/features/studio/types";
import { Button, FileDropZone } from "@/shared/components";
import { I18N_KEYS, tr } from "@/shared/i18n";
import { joinClasses } from "@/shared/styles/join-classes";
import { VIDEO_ACCEPT } from "@/shared/utils";
import type { JSX } from "react";

/** Lets the user give a Reel's video (a public link or a file) when Instagram does not share it. */
export function ReferenceVideo({
  file,
  link,
  shared,
  downloads,
  writtenFrom,
  onFile,
  onLink,
}: {
  file: File | null;
  link: string;
  /** Instagram shares the file of this Reel. */
  shared: boolean;
  /** The server downloads the video from the public post by itself. */
  downloads: boolean;
  writtenFrom: Brief["writtenFrom"];
  onFile: (file: File | null) => void;
  onLink: (link: string) => void;
}): JSX.Element | null {
  if (file)
    return (
      <div className={classes.row}>
        <span className={classes.small}>{tr(I18N_KEYS.AI_WILL_WATCH_FILE, { value1: file.name })}</span>
        <Button variant="link" onClick={() => onFile(null)}>
          {tr(I18N_KEYS.REMOVE)}
        </Button>
      </div>
    );
  if (shared && writtenFrom !== "cover") return null;
  const watched: boolean = writtenFrom === "video";
  const guessed: boolean = writtenFrom === "cover";
  const calm: boolean = watched || (downloads && !guessed);
  return (
    <>
      <p className={joinClasses(classes.small, calm ? classes.muted : classes.errorText)}>
        {tr(
          guessed
            ? downloads
              ? I18N_KEYS.DOWNLOAD_FAILED
              : I18N_KEYS.WRITTEN_FROM_COVER
            : downloads
              ? I18N_KEYS.DOWNLOADS_REEL
              : watched
                ? I18N_KEYS.ADD_VIDEO_AGAIN
                : I18N_KEYS.ONLY_COVER_SHARED,
        )}
      </p>
      <input
        type="url"
        value={link}
        aria-label={tr(I18N_KEYS.VIDEO_LINK)}
        placeholder={tr(I18N_KEYS.PASTE_SHORT_LINK)}
        onChange={(event) => onLink(event.target.value)}
      />
      <FileDropZone accept={VIDEO_ACCEPT} onFiles={(files) => onFile(files[0] ?? null)}>
        {tr(I18N_KEYS.DROP_REEL_VIDEO)}
      </FileDropZone>
      <p className={joinClasses(classes.small, classes.muted)}>{tr(I18N_KEYS.SCREEN_RECORDING_HINT)}</p>
    </>
  );
}
