import classes from "../styles/classes";
import { joinClasses } from "@/shared/styles/join-classes";
import { I18N_KEYS, locale, tr } from "@/shared/i18n";
import type { State, TabProps } from "@/shared/types";
import { useEffect, useState, type JSX } from "react";
import { api } from "@/shared/api";
import { useBusy } from "@/shared/hooks";
import { Panel, Badge, Button } from "@/shared/components";

type Character = { text: string; look: string; name: string | null };

const LOOK_MAX: number = 2000;

/**
 * Who she is. The profile (name, style, voice, rules) is read by Gemini for every prompt and caption.
 * The look is her appearance in a few lines, sent to the image model with every generated picture.
 */
export function CharacterPanel({ notify, active }: Pick<TabProps, "notify" | "active">): JSX.Element {
  const [saved, setSaved]: State<Character | null> = useState<Character | null>(null);
  const [text, setText]: State<string> = useState("");
  const [look, setLook]: State<string> = useState("");
  const [busy, run]: ReturnType<typeof useBusy> = useBusy();
  useEffect(() => {
    if (active && !saved)
      api<Character>("/api/persona")
        .then((persona) => {
          setSaved(persona);
          setText(persona.text);
          setLook(persona.look);
        })
        .catch((error) => notify(error.message, "error"));
  }, [active]);
  const dirty: boolean = !!saved && (text !== saved.text || look !== saved.look);
  const save: () => Promise<void> = () =>
    run(
      "save",
      async () => {
        const persona: Character = await api<Character>("/api/persona", {
          method: "PUT",
          json: {
            ...(text !== saved?.text ? { text } : {}),
            ...(look !== saved?.look ? { look } : {}),
          },
        });
        setSaved(persona);
        setText(persona.text);
        setLook(persona.look);
        notify(
          persona.name
            ? tr(I18N_KEYS.PERSONA_SAVED_VALUE1, { value1: persona.name })
            : tr(I18N_KEYS.PERSONA_SAVED_TIP_ADD),
        );
      },
      (message) => notify(message, "error"),
    );
  const saveOnShortcut: (event: React.KeyboardEvent) => void = (event: React.KeyboardEvent) => {
    if ((event.metaKey || event.ctrlKey) && event.key === "s") {
      event.preventDefault();
      if (dirty) void save();
    }
  };
  const download: () => void = () => {
    const url: string = URL.createObjectURL(new Blob([text], { type: "text/markdown" }));
    const link: HTMLAnchorElement & { href: string; download: string } = Object.assign(document.createElement("a"), {
      href: url,
      download: "persona.md",
    });
    link.click();
    URL.revokeObjectURL(url);
  };
  return (
    <Panel
      id="persona"
      title={tr(I18N_KEYS.CHARACTER)}
      keepExtra
      extra={
        <>
          {dirty && <span className={joinClasses(classes.small, classes.errorText)}>{tr(I18N_KEYS.NOT_SAVED)}</span>}
          {saved?.name && <Badge tone="published">{saved.name}</Badge>}
        </>
      }
    >
      <label className={classes.personaFieldLabel} htmlFor="persona-profile">
        {tr(I18N_KEYS.PROFILE)}
      </label>
      <p className={joinClasses(classes.muted, classes.small)}>{tr(I18N_KEYS.HER_NAME_LOOK_STYLE)}</p>
      <textarea
        id="persona-profile"
        className={classes.personaText}
        rows={12}
        spellCheck={false}
        value={text}
        placeholder={tr(I18N_KEYS.NAME_AGE_STYLE_VOICE)}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={saveOnShortcut}
      />
      <label className={classes.personaFieldLabel} htmlFor="persona-look">
        {tr(I18N_KEYS.LOOK_FOR_GENERATED_IMAGES)}
      </label>
      <p className={joinClasses(classes.muted, classes.small)}>{tr(I18N_KEYS.HER_APPEARANCE_FEW_LINES)}</p>
      <textarea
        id="persona-look"
        className={classes.personaLook}
        rows={4}
        maxLength={LOOK_MAX}
        value={look}
        placeholder={tr(I18N_KEYS.E_G_25_YEAR)}
        onChange={(event) => setLook(event.target.value)}
        onKeyDown={saveOnShortcut}
      />
      <div className={classes.row}>
        <span className={joinClasses(classes.small, classes.muted)}>
          {text.length.toLocaleString(locale())} {tr(I18N_KEYS.NUMBER_20_000_CHARACTERS)}
          {dirty ? " " + tr(I18N_KEYS.NOT_SAVED_WITH_SEPARATOR) : ""}
        </span>
        <span className={classes.grow} />
        <Button type="button" disabled={!text} onClick={download}>
          {tr(I18N_KEYS.DOWNLOAD_MD)}
        </Button>
        <Button
          type="button"
          disabled={!dirty || !!busy}
          onClick={() => {
            setText(saved!.text);
            setLook(saved!.look);
          }}
        >
          {tr(I18N_KEYS.UNDO_CHANGES)}
        </Button>
        <Button variant="primary" disabled={!dirty || !!busy} onClick={save}>
          {busy ? tr(I18N_KEYS.SAVING) : tr(I18N_KEYS.SAVE)}
        </Button>
      </div>
    </Panel>
  );
}
