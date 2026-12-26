import classes from "../styles/classes";
import { joinClasses } from "@/shared/styles/join-classes";
import { I18N_KEYS, tr } from "@/shared/i18n";
import type { Notify, State, TabProps } from "@/shared/types";
import { useEffect, useRef, useState, type CSSProperties, type RefObject, type JSX } from "react";
import { api, requestBlob } from "@/shared/api";
import { useBusy } from "@/shared/hooks";
import { Button, ButtonLink, CloseButton, FeatureNotice, NativeSelect, Panel, Spinner } from "@/shared/components";
import { useElapsed } from "@/shared/hooks";
import { featureReady } from "@/shared/utils";
import type { PersonaLibrary, PersonaMedia } from "../types";
import { IMAGE_SIZES, parseImageSize } from "../utils/image-sizes";
import { PresetPicker } from "./preset-picker";

type Shot = { id: number; url: string; blob: Blob; width: number; height: number; saved: boolean };

const KEEP_SHOTS: number = 6;

/** A tile as tall as the picture will be (its own aspect ratio, not a fixed crop). */
const tileShape: (width: number, height: number) => CSSProperties = (width: number, height: number) => ({
  aspectRatio: `${width} / ${height}`,
});

/** Where the next picture will appear while it is being made: same place and shape, so nothing jumps. */
function PendingShot({ width, height }: { width: number; height: number }) {
  const seconds: number = useElapsed();
  return (
    <figure className={classes.personaShot} aria-busy="true">
      <div className={classes.personaShotPending} style={tileShape(width, height)}>
        <Spinner />
        <span>{tr(I18N_KEYS.GENERATING_IMAGE)}</span>
        <span className={joinClasses(classes.small, classes.muted)}>
          {tr(I18N_KEYS.VALUE1_S, { value1: seconds.toFixed(0) })} · {tr(I18N_KEYS.USUALLY_2_10_S)}
        </span>
      </div>
    </figure>
  );
}

/**
 * Try a look: a free idea and a preset, straight to the image model, without a trend post.
 * The pictures live in this page only; a good one can be added to the gallery, where it can become a reference.
 */
export function ImaginePanel({
  library,
  notify,
  reload,
  status,
  go,
}: {
  library: PersonaLibrary | undefined;
  notify: Notify;
  reload: () => Promise<void>;
  status: TabProps["status"];
  go: TabProps["go"];
}): JSX.Element {
  const [busy, run]: ReturnType<typeof useBusy> = useBusy();
  const [scene, setScene]: State<string> = useState("");
  const [presetId, setPresetId]: State<string | null> = useState<string | null>(null);
  const [size, setSize]: State<string> = useState(IMAGE_SIZES[0]?.value ?? "1080x1350");
  const [shots, setShots]: State<Shot[]> = useState<Shot[]>([]);
  const nextId: RefObject<number> = useRef(1);
  const live: RefObject<Shot[]> = useRef<Shot[]>([]);
  live.current = shots;
  // The pictures are browser object URLs: free them when the page goes away.
  useEffect(() => () => live.current.forEach((shot) => URL.revokeObjectURL(shot.url)), []);
  const onError: (message: string) => void = (message: string) => notify(message, "error");
  const enabled: boolean = featureReady(status, "image-ai");

  const generate: () => Promise<void> = () =>
    run(
      "generate",
      async () => {
        const { width, height }: { width: number; height: number } = parseImageSize(size);
        const blob: Blob = await requestBlob("/api/persona/render", { scene, presetId, width, height });
        const shot: Shot = { id: nextId.current++, url: URL.createObjectURL(blob), blob, width, height, saved: false };
        setShots((current) => {
          current.slice(KEEP_SHOTS - 1).forEach((old) => URL.revokeObjectURL(old.url));
          return [shot, ...current.slice(0, KEEP_SHOTS - 1)];
        });
      },
      onError,
    );
  const discard: (id: number) => void = (id: number) =>
    setShots((current) => {
      current.filter((shot) => shot.id === id).forEach((shot) => URL.revokeObjectURL(shot.url));
      return current.filter((shot) => shot.id !== id);
    });
  const clearAll: () => void = () =>
    setShots((current) => {
      current.forEach((shot) => URL.revokeObjectURL(shot.url));
      return [];
    });
  const pending: { width: number; height: number } | null = busy === "generate" ? parseImageSize(size) : null;
  const keep: (shot: Shot) => Promise<void> = (shot: Shot) =>
    run(
      "keep:" + shot.id,
      async () => {
        await api<PersonaMedia>(`/api/persona/media?w=${shot.width}&h=${shot.height}`, {
          method: "POST",
          body: shot.blob,
          headers: { "Content-Type": shot.blob.type || "image/png" },
        });
        setShots((current) => current.map((other) => (other.id === shot.id ? { ...other, saved: true } : other)));
        await reload();
        notify(tr(I18N_KEYS.ADDED_CHARACTER_GALLERY));
      },
      onError,
    );

  return (
    <Panel id="persona-imagine" title={tr(I18N_KEYS.TRY_A_LOOK)}>
      <p className={joinClasses(classes.muted, classes.small)}>{tr(I18N_KEYS.DESCRIBE_ANY_SCENE_PICK)}</p>
      <FeatureNotice status={status} feature="image-ai" go={go} />
      <PresetPicker presets={library?.presets ?? []} value={presetId} onChange={setPresetId} />
      <textarea
        className={classes.personaScene}
        rows={3}
        value={scene}
        maxLength={2000}
        aria-label={tr(I18N_KEYS.SCENE)}
        placeholder={tr(I18N_KEYS.E_G_EATING_RAMEN)}
        onChange={(event) => setScene(event.target.value)}
      />
      <div className={classes.row}>
        <NativeSelect<string>
          aria-label={tr(I18N_KEYS.IMAGE_SIZE)}
          value={size}
          onChange={setSize}
          options={IMAGE_SIZES}
        />
        <span className={joinClasses(classes.small, classes.muted)}>
          {tr(I18N_KEYS.REFERENCE_IMAGES_SENT_PROMPT, { value1: library?.generation.references ?? 0 })}
        </span>
        <span className={classes.grow} />
        {shots.length > 1 && (
          <Button variant="link" disabled={!!busy} onClick={clearAll}>
            {tr(I18N_KEYS.CLEAR_ALL_PICTURES)}
          </Button>
        )}
        <Button
          variant="primary"
          disabled={!!busy || !enabled || (!scene.trim() && !presetId)}
          onClick={() => void generate()}
        >
          {busy === "generate" ? tr(I18N_KEYS.GENERATING_IMAGE) : tr(I18N_KEYS.GENERATE)}
        </Button>
      </div>
      {(pending || shots.length > 0) && (
        <div className={classes.personaShots}>
          {pending && <PendingShot width={pending.width} height={pending.height} />}
          {shots.map((shot) => (
            <figure key={shot.id} className={classes.personaShot}>
              <div className={classes.personaShotFrame} style={tileShape(shot.width, shot.height)}>
                <a href={shot.url} target="_blank" rel="noreferrer">
                  <img src={shot.url} alt={tr(I18N_KEYS.GENERATED_PICTURE)} width={shot.width} height={shot.height} />
                </a>
                <span className={classes.personaShotRemove}>
                  <CloseButton
                    size="sm"
                    overlay
                    label={tr(I18N_KEYS.REMOVE_THIS_PICTURE)}
                    disabled={busy === "keep:" + shot.id}
                    onClick={() => discard(shot.id)}
                  />
                </span>
              </div>
              <figcaption>
                <Button disabled={!!busy || shot.saved} onClick={() => void keep(shot)}>
                  {shot.saved ? tr(I18N_KEYS.IN_THE_GALLERY) : tr(I18N_KEYS.ADD_TO_GALLERY)}
                </Button>
                <ButtonLink href={shot.url} download={`persona-${shot.id}.png`}>
                  {tr(I18N_KEYS.DOWNLOAD)}
                </ButtonLink>
              </figcaption>
            </figure>
          ))}
        </div>
      )}
    </Panel>
  );
}
