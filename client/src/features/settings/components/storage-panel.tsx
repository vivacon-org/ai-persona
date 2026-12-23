import classes from "@/features/settings/styles/classes";
import { useEffect, useState, type JSX } from "react";
import type { StorageView, StoredFile } from "@/features/settings/types";
import { api, request } from "@/shared/api";
import { Button, Meter, Panel, StatusMessage } from "@/shared/components";
import { useBusy } from "@/shared/hooks";
import { I18N_KEYS, tr } from "@/shared/i18n";
import { joinClasses } from "@/shared/styles/join-classes";
import type { PreviewMedia, State, TabProps } from "@/shared/types";
import { errorMessage, formatBytes, resultPreview } from "@/shared/utils";
import { ConfirmDialog } from "./confirm-dialog";
import { StorageTile } from "./storage-tile";

const MEGABYTE: number = 1024 * 1024;
/** Most files the server deletes in one request. */
const DELETE_AT_ONCE = 24;

const megabytes = (bytes: number): number => Math.round((bytes / MEGABYTE) * 10) / 10;

/** How full the account's storage is, and this persona's files, largest first, to choose and delete. */
export function StoragePanel({ notify, active }: Pick<TabProps, "notify" | "active">): JSX.Element {
  const [view, setView]: State<StorageView | null> = useState<StorageView | null>(null);
  const [chosen, setChosen]: State<ReadonlySet<string>> = useState<ReadonlySet<string>>(new Set());
  const [confirming, setConfirming]: State<boolean> = useState(false);
  const [busy, run]: ReturnType<typeof useBusy> = useBusy();

  // request, not api: sizes change with every upload, so nothing here is worth keeping.
  const load = async (): Promise<void> => {
    setView(await request<StorageView>("/api/storage"));
    setChosen(new Set());
  };
  useEffect(() => {
    if (active) load().catch((error: unknown) => notify(errorMessage(error), "error"));
  }, [active]);

  if (!view)
    return (
      <Panel title={tr(I18N_KEYS.STORAGE)}>
        <StatusMessage tone="loading" />
      </Panel>
    );
  const { files, next }: StorageView = view;
  const previews: PreviewMedia[] = files.map(({ file }) => resultPreview(file));
  const chosenFiles: StoredFile[] = files.filter(({ file }) => chosen.has(file));
  const chosenSize: string = formatBytes(chosenFiles.reduce((sum, { bytes }) => sum + bytes, 0));
  const toggle = (file: string): void => {
    const nextChosen: Set<string> = new Set(chosen);
    if (!nextChosen.delete(file)) nextChosen.add(file);
    setChosen(nextChosen);
  };
  const loadMore = (): Promise<void> =>
    run(
      "more",
      async () => {
        const page: StorageView = await request<StorageView>(`/api/storage?after=${encodeURIComponent(next ?? "")}`);
        const shown: Set<string> = new Set(files.map(({ file }) => file));
        setView({ ...page, files: [...files, ...page.files.filter(({ file }) => !shown.has(file))] });
      },
      (message) => notify(message, "error"),
    );
  const deleteChosen = async (): Promise<void> => {
    const names: string[] = chosenFiles.map(({ file }) => file);
    let deleted: number = 0;
    for (let start: number = 0; start < names.length; start += DELETE_AT_ONCE)
      deleted += (
        await api<{ deleted: number }>("/api/storage/delete", {
          json: { files: names.slice(start, start + DELETE_AT_ONCE) },
        })
      ).deleted;
    setConfirming(false);
    notify(
      deleted === names.length
        ? tr(I18N_KEYS.FILES_DELETED, { value1: deleted })
        : tr(I18N_KEYS.FILES_PARTLY_DELETED, { value1: deleted, value2: names.length }),
      deleted === names.length ? "ok" : "error",
    );
    await load();
  };

  return (
    <Panel title={tr(I18N_KEYS.STORAGE)}>
      <Meter
        label={tr(I18N_KEYS.STORAGE_USED)}
        used={megabytes(view.usedBytes)}
        max={megabytes(view.limitBytes)}
        unit=" MB"
      />
      <p className={joinClasses(classes.small, classes.muted)}>
        {tr(I18N_KEYS.STORAGE_SHARED, { value1: formatBytes(view.personaBytes) })}
      </p>
      {files.length === 0 ? (
        <p className={classes.muted}>{tr(I18N_KEYS.STORAGE_EMPTY)}</p>
      ) : (
        <>
          <div className={classes.storageBar}>
            <span className={joinClasses(classes.small, classes.muted, classes.grow)} aria-live="polite">
              {chosenFiles.length
                ? tr(I18N_KEYS.FILES_CHOSEN, { value1: chosenFiles.length, value2: chosenSize })
                : tr(I18N_KEYS.LARGEST_FILES_FIRST)}
            </span>
            {chosenFiles.length > 0 && (
              <Button onClick={() => setChosen(new Set())}>{tr(I18N_KEYS.CLEAR_SELECTION)}</Button>
            )}
            <Button variant="danger" disabled={!chosenFiles.length} onClick={() => setConfirming(true)}>
              {tr(I18N_KEYS.DELETE_FILES)}
            </Button>
          </div>
          <ul className={classes.storageGrid}>
            {files.map((item, index) => (
              <StorageTile
                key={item.file}
                item={item}
                previews={previews}
                index={index}
                chosen={chosen.has(item.file)}
                onToggle={() => toggle(item.file)}
              />
            ))}
          </ul>
          {next && (
            <Button disabled={Boolean(busy)} onClick={() => void loadMore()}>
              {tr(I18N_KEYS.LOAD_MORE)}
            </Button>
          )}
        </>
      )}
      {confirming && (
        <ConfirmDialog
          icon="trash"
          title={tr(I18N_KEYS.DELETE_FILES)}
          text={tr(I18N_KEYS.DELETE_FILES_ASK, { value1: chosenFiles.length, value2: chosenSize })}
          onClose={() => setConfirming(false)}
          onConfirm={deleteChosen}
        />
      )}
    </Panel>
  );
}
