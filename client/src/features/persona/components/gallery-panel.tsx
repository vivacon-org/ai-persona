import type { JSX } from "react";
import classes from "../styles/classes";
import { joinClasses } from "@/shared/styles/join-classes";
import { I18N_KEYS, tr } from "@/shared/i18n";
import type { Notify, PreviewMedia } from "@/shared/types";
import { api } from "@/shared/api";
import { useBusy } from "@/shared/hooks";
import { prepareUpload, resultPreview } from "@/shared/utils";
import { InfiniteList, Badge, Button, FileDropZone, MediaThumbnail, Panel, StatusMessage } from "@/shared/components";
import type { PersonaLibrary, PersonaMedia } from "../types";

/**
 * Pictures that show who she is (images only). Pinned images go to the image model with every generation,
 * so the generated woman keeps the same face and body.
 */
export function GalleryPanel({
  library,
  notify,
  reload,
}: {
  library: PersonaLibrary | undefined;
  notify: Notify;
  reload: () => Promise<void>;
}): JSX.Element {
  const [busy, run]: ReturnType<typeof useBusy> = useBusy();
  const onError: (message: string) => void = (message: string) => notify(message, "error");
  const media: PersonaMedia[] = library?.media ?? [];
  const pinned: number = media.filter((item) => item.reference).length;
  const maxPinned: number = library?.limits.references ?? 4;
  const maxMedia: number = library?.limits.media ?? 24;
  const previews: PreviewMedia[] = media.map((item, index) =>
    resultPreview(item.file, item.note || tr(I18N_KEYS.CHARACTER_FILE_VALUE1, { value1: index + 1 })),
  );

  const upload: (files: File[]) => Promise<void> = (files: File[]) =>
    run(
      "upload",
      async () => {
        // One after the other: the server pins the first images as references and counts them as they arrive.
        let failed: number = 0;
        let lastError: string = "";
        for (const picked of files) {
          try {
            const prepared: { file: File; width: number; height: number } = await prepareUpload(picked);
            await api<PersonaMedia>(`/api/persona/media?w=${prepared.width}&h=${prepared.height}`, {
              method: "POST",
              body: prepared.file,
              headers: { "Content-Type": prepared.file.type || "image/jpeg" },
            });
          } catch (error) {
            failed++;
            lastError = (error as Error).message;
          }
        }
        await reload();
        if (failed)
          throw new Error(tr(I18N_KEYS.FILE_S_FAILED, { value1: failed, value2: files.length, value3: lastError }));
        notify(tr(I18N_KEYS.ADDED_CHARACTER_GALLERY));
      },
      onError,
    );
  const patch: (item: PersonaMedia, body: { note?: string; reference?: boolean }) => Promise<void> = (
    item: PersonaMedia,
    body: { note?: string; reference?: boolean },
  ) =>
    run(
      "patch:" + item.id,
      async () => {
        await api(`/api/persona/media/${item.id}`, { method: "PATCH", json: body });
        await reload();
      },
      onError,
    );
  const remove: (item: PersonaMedia) => void = (item: PersonaMedia) => {
    if (!confirm(tr(I18N_KEYS.REMOVE_FILE_CHARACTER_GALLERY))) return;
    void run(
      "remove:" + item.id,
      async () => {
        await api(`/api/persona/media/${item.id}`, { method: "DELETE" });
        await reload();
      },
      onError,
    );
  };

  return (
    <Panel
      id="persona-gallery"
      title={tr(I18N_KEYS.CHARACTER_PHOTOS)}
      keepExtra
      extra={
        <span className={joinClasses(classes.muted, classes.small)}>
          {tr(I18N_KEYS.REFERENCES_FILES, {
            value1: pinned,
            value2: maxPinned,
            value3: media.length,
            value4: maxMedia,
          })}
        </span>
      }
    >
      <p className={joinClasses(classes.muted, classes.small)}>{tr(I18N_KEYS.UPLOAD_FILES, { value1: maxPinned })}</p>
      <FileDropZone
        accept="image/png,image/jpeg,image/webp"
        multiple
        disabled={!!busy || media.length >= maxMedia}
        onFiles={(files) => void upload(files)}
      >
        {busy === "upload"
          ? tr(I18N_KEYS.CONVERTING_AND_UPLOADING)
          : media.length >= maxMedia
            ? tr(I18N_KEYS.GALLERY_FULL_REMOVE_FILE)
            : tr(I18N_KEYS.DROP_PHOTOS_CHARACTER_HERE)}
      </FileDropZone>
      {!library ? (
        <StatusMessage tone="loading" />
      ) : (
        media.length > 0 && (
          <InfiniteList items={media} className={classes.personaGallery}>
            {(item, index) => (
              <figure
                key={item.id}
                className={joinClasses(classes.personaGalleryItem, item.reference ? classes.personaPinned : "")}
              >
                <MediaThumbnail items={previews} index={index} />
                {item.reference && (
                  <Badge className={classes.personaGalleryBadge} status>
                    {tr(I18N_KEYS.REFERENCE)}
                  </Badge>
                )}
                <figcaption>
                  <input
                    key={item.note}
                    defaultValue={item.note}
                    maxLength={200}
                    aria-label={tr(I18N_KEYS.NOTE)}
                    placeholder={tr(I18N_KEYS.NOTE_E_G_FRONT)}
                    onBlur={(event) => {
                      if (event.target.value.trim() !== item.note) void patch(item, { note: event.target.value });
                    }}
                  />
                  <div className={classes.row}>
                    {item.kind === "image" && (
                      <Button
                        disabled={!!busy || (!item.reference && pinned >= maxPinned)}
                        title={
                          !item.reference && pinned >= maxPinned ? tr(I18N_KEYS.UNPIN_ANOTHER_IMAGE_FIRST) : undefined
                        }
                        onClick={() => void patch(item, { reference: !item.reference })}
                      >
                        {item.reference ? tr(I18N_KEYS.UNPIN) : tr(I18N_KEYS.USE_AS_REFERENCE)}
                      </Button>
                    )}
                    <span className={classes.grow} />
                    <Button variant="danger-quiet" disabled={!!busy} onClick={() => remove(item)}>
                      {tr(I18N_KEYS.REMOVE)}
                    </Button>
                  </div>
                </figcaption>
              </figure>
            )}
          </InfiniteList>
        )
      )}
    </Panel>
  );
}
