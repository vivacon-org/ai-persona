import classes from "@/features/settings/styles/classes";
import { joinClasses } from "@/shared/styles/join-classes";
import { useEffect, useState, type JSX } from "react";
import { api, createPersona, openPersona, PERSONAS_EVENT, switchPersona } from "@/shared/api";
import { Badge, Button, Panel } from "@/shared/components";
import { useBusy } from "@/shared/hooks";
import { I18N_KEYS, tr } from "@/shared/i18n";
import type { AuthStatus, Persona, State, TabProps } from "@/shared/types";

const NAME_MAX: number = 80;

function PersonaRow({
  persona,
  busy,
  onRename,
  onOpen,
}: {
  persona: Persona;
  busy: boolean;
  onRename: (name: string) => void;
  onOpen: () => void;
}) {
  const [name, setName]: State<string> = useState(persona.name);
  const changed: boolean = name.trim() !== "" && name.trim() !== persona.name;
  return (
    <form
      className={classes.row}
      onSubmit={(event) => {
        event.preventDefault();
        if (changed) onRename(name.trim());
      }}
    >
      <input
        className={classes.grow}
        aria-label={tr(I18N_KEYS.NAME_OF_THE_PERSONA)}
        maxLength={NAME_MAX}
        value={name}
        onChange={(event) => setName(event.target.value)}
      />
      {changed && (
        <Button type="submit" disabled={busy}>
          {tr(I18N_KEYS.SAVE_NAME)}
        </Button>
      )}
      {persona.id === openPersona()?.id ? (
        <Badge tone="published" status>
          {tr(I18N_KEYS.OPEN_NOW)}
        </Badge>
      ) : (
        <Button disabled={busy} onClick={onOpen}>
          {tr(I18N_KEYS.OPEN_VALUE1, { value1: persona.name })}
        </Button>
      )}
    </form>
  );
}

/** The account's personas: rename, open, and make a new one. */
export function PersonasPanel({ notify, active }: Pick<TabProps, "notify" | "active">): JSX.Element {
  const [personas, setPersonas]: State<Persona[]> = useState<Persona[]>([]);
  const [newName, setNewName]: State<string> = useState("");
  const [busy, run]: ReturnType<typeof useBusy> = useBusy();
  const onError: (message: string) => void = (message) => notify(message, "error");
  const load: () => Promise<void> = async () => setPersonas((await api<AuthStatus>("/api/auth/status")).personas);
  useEffect(() => {
    if (active) load().catch(() => {});
  }, [active]);
  return (
    <Panel id="personas" title={tr(I18N_KEYS.PERSONAS)}>
      <div className={classes.col} style={{ gap: 14 }}>
        <span className={joinClasses(classes.small, classes.muted)}>{tr(I18N_KEYS.EACH_PERSONA_OWN_SOCIAL)}</span>
        {personas.map((persona) => (
          <PersonaRow
            key={persona.id + persona.name}
            persona={persona}
            busy={!!busy}
            onOpen={() => run(persona.id, () => switchPersona(persona.id), onError)}
            onRename={(name) =>
              run(
                persona.id,
                async () => {
                  await api(`/api/personas/${encodeURIComponent(persona.id)}`, { method: "PATCH", json: { name } });
                  await load();
                  dispatchEvent(new Event(PERSONAS_EVENT));
                  notify(tr(I18N_KEYS.NAME_SAVED));
                },
                onError,
              )
            }
          />
        ))}
        <form
          className={classes.row}
          onSubmit={(event) => {
            event.preventDefault();
            void run("new", () => createPersona(newName.trim()), onError);
          }}
        >
          <input
            className={classes.grow}
            aria-label={tr(I18N_KEYS.NAME_NEW_PERSONA)}
            placeholder={tr(I18N_KEYS.NAME_NEW_PERSONA)}
            maxLength={NAME_MAX}
            value={newName}
            onChange={(event) => setNewName(event.target.value)}
          />
          <Button variant="primary" type="submit" disabled={!!busy || !newName.trim()}>
            {tr(I18N_KEYS.CREATE_AND_OPEN)}
          </Button>
        </form>
      </div>
    </Panel>
  );
}
