import classes from "@/features/settings/styles/classes";
import { joinClasses } from "@/shared/styles/join-classes";
import { useEffect, useState, type JSX } from "react";
import { api, createPersona, openPersona, PERSONAS_EVENT, switchPersona } from "@/shared/api";
import { ActionMenu, Badge, Button, Panel } from "@/shared/components";
import { useBusy } from "@/shared/hooks";
import { I18N_KEYS, tr } from "@/shared/i18n";
import type { AuthStatus, Persona, State, TabProps } from "@/shared/types";
import { DeletePersona } from "./delete-persona";

const NAME_MAX: number = 80;

function PersonaRow({
  persona,
  busy,
  onRename,
  onOpen,
  onDelete,
}: {
  persona: Persona;
  busy: boolean;
  onRename: (name: string) => void;
  onOpen: () => void;
  onDelete: () => void;
}) {
  const [draft, setDraft]: State<string | null> = useState<string | null>(null);
  const isOpen: boolean = persona.id === openPersona()?.id;
  if (draft !== null)
    return (
      <li>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (draft.trim() === persona.name) setDraft(null);
            else if (draft.trim()) onRename(draft.trim());
          }}
        >
          <input
            autoFocus
            aria-label={tr(I18N_KEYS.NAME_OF_THE_PERSONA)}
            maxLength={NAME_MAX}
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => event.key === "Escape" && setDraft(null)}
          />
          <Button variant="primary" type="submit" disabled={busy || !draft.trim()}>
            {tr(I18N_KEYS.SAVE_NAME)}
          </Button>
          <Button onClick={() => setDraft(null)}>{tr(I18N_KEYS.CANCEL)}</Button>
        </form>
      </li>
    );
  return (
    <li>
      <i className={classes.personaInitial} aria-hidden="true">
        {[...persona.name][0]?.toUpperCase()}
      </i>
      <b>{persona.name}</b>
      {isOpen && (
        <Badge tone="published" status>
          {tr(I18N_KEYS.OPEN_NOW)}
        </Badge>
      )}
      <span className={classes.grow} />
      {!isOpen && (
        <Button disabled={busy} aria-label={tr(I18N_KEYS.OPEN_VALUE1, { value1: persona.name })} onClick={onOpen}>
          {tr(I18N_KEYS.OPEN)}
        </Button>
      )}
      <ActionMenu
        label={tr(I18N_KEYS.MORE_FOR_VALUE1, { value1: persona.name })}
        disabled={busy}
        actions={[
          { label: tr(I18N_KEYS.RENAME), onSelect: () => setDraft(persona.name) },
          {
            label: tr(I18N_KEYS.DELETE),
            onSelect: onDelete,
            danger: true,
            unavailable: isOpen ? tr(I18N_KEYS.OPEN_ANOTHER_PERSONA_FIRST) : null,
          },
        ]}
      />
    </li>
  );
}

/** The account's personas: open, rename, delete, and make a new one. */
export function PersonasPanel({ notify, active }: Pick<TabProps, "notify" | "active">): JSX.Element {
  const [personas, setPersonas]: State<Persona[]> = useState<Persona[]>([]);
  const [newName, setNewName]: State<string> = useState("");
  const [deleting, setDeleting]: State<Persona | null> = useState<Persona | null>(null);
  const [busy, run]: ReturnType<typeof useBusy> = useBusy();
  const onError: (message: string) => void = (message) => notify(message, "error");
  const load: () => Promise<void> = async () => setPersonas((await api<AuthStatus>("/api/auth/status")).personas);
  useEffect(() => {
    if (active) load().catch(() => {});
  }, [active]);
  return (
    <Panel title={tr(I18N_KEYS.PERSONAS)}>
      <div className={classes.col} style={{ gap: 14 }}>
        <span className={joinClasses(classes.small, classes.muted)}>{tr(I18N_KEYS.EACH_PERSONA_OWN_SOCIAL)}</span>
        <ul className={classes.personaList}>
          {personas.map((persona) => (
            <PersonaRow
              key={persona.id + persona.name}
              persona={persona}
              busy={!!busy}
              onDelete={() => setDeleting(persona)}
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
        </ul>
        <form
          className={classes.personaNew}
          onSubmit={(event) => {
            event.preventDefault();
            void run("new", () => createPersona(newName.trim()), onError);
          }}
        >
          <input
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
      {deleting && (
        <DeletePersona
          persona={deleting}
          onClose={() => setDeleting(null)}
          onDeleted={async () => {
            setDeleting(null);
            notify(tr(I18N_KEYS.PERSONA_WAS_DELETED, { value1: deleting.name }));
            await load();
            dispatchEvent(new Event(PERSONAS_EVENT));
          }}
        />
      )}
    </Panel>
  );
}
