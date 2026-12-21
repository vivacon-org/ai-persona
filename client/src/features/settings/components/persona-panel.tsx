import classes from "@/features/settings/styles/classes";
import { joinClasses } from "@/shared/styles/join-classes";
import { I18N_KEYS, locale, tr } from "@/shared/i18n";
import type { State, TabProps } from "@/shared/types";
import { useEffect, useState, type JSX } from "react";
import { api } from "@/shared/api";
import { useBusy } from "@/shared/hooks";
import { Panel, Badge, Button } from "@/shared/components";

/** Her profile: name, look, style, voice, rules. Gemini reads it for every prompt and caption. */
export function PersonaPanel({ notify, active }: Pick<TabProps, "notify" | "active">): JSX.Element {
  const [saved, setSaved]: State<{ text: string; name: string | null } | null> = useState<{
    text: string;
    name: string | null;
  } | null>(null);
  const [text, setText]: State<string> = useState("");
  const [busy, run]: readonly [
    string | null,
    (key: string, action: () => Promise<void>, onError: (message: string) => void) => Promise<void>,
  ] = useBusy();
  useEffect(() => {
    if (active && !saved)
      api<{ text: string; name: string | null }>("/api/persona")
        .then((persona) => {
          setSaved(persona);
          setText(persona.text);
        })
        .catch((error) => notify(error.message, "error"));
  }, [active]);
  const dirty: boolean = !!saved && text !== saved.text;
  const save: () => Promise<void> = () =>
    run(
      "save",
      async () => {
        const persona: { text: string; name: string | null } = await api<{ text: string; name: string | null }>(
          "/api/persona",
          { method: "PUT", json: { text } },
        );
        setSaved(persona);
        setText(persona.text);
        notify(
          persona.name
            ? tr(I18N_KEYS.PERSONA_SAVED_VALUE1, { value1: persona.name })
            : tr(I18N_KEYS.PERSONA_SAVED_TIP_ADD),
        );
      },
      (message) => notify(message, "error"),
    );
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
      title={tr(I18N_KEYS.PERSONA)}
      keepExtra
      extra={
        <>
          {dirty && <span className={joinClasses(classes.small, classes.errorText)}>{tr(I18N_KEYS.NOT_SAVED)}</span>}
          {saved?.name && <Badge tone="published">{saved.name}</Badge>}
        </>
      }
    >
      <p className={joinClasses(classes.muted, classes.small)}>{tr(I18N_KEYS.HER_NAME_LOOK_STYLE)}</p>
      <textarea
        className={classes.personaText}
        rows={14}
        spellCheck={false}
        value={text}
        placeholder={tr(I18N_KEYS.NAME_AGE_STYLE_VOICE)}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          if ((event.metaKey || event.ctrlKey) && event.key === "s") {
            event.preventDefault();
            if (dirty) save();
          }
        }}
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
        <Button type="button" disabled={!dirty || !!busy} onClick={() => setText(saved!.text)}>
          {tr(I18N_KEYS.UNDO_CHANGES)}
        </Button>
        <Button variant="primary" disabled={!dirty || !!busy} onClick={save}>
          {busy ? tr(I18N_KEYS.SAVING) : tr(I18N_KEYS.SAVE)}
        </Button>
      </div>
    </Panel>
  );
}
