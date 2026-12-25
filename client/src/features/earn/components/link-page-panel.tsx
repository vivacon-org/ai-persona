import classes from "@/features/earn/styles/classes";
import type { LinkPage } from "@/features/earn/types";
import { handleFromName } from "@/features/earn/utils/handle-from-name";
import { api, openPersona } from "@/shared/api";
import { Button, ButtonLink, Panel, StatusMessage } from "@/shared/components";
import { useBusy } from "@/shared/hooks";
import { I18N_KEYS, tr, translateExternalText } from "@/shared/i18n";
import { joinClasses } from "@/shared/styles/join-classes";
import type { Notify, State } from "@/shared/types";
import { copy, errorMessage } from "@/shared/utils";
import { useState, type FormEvent, type JSX } from "react";

/** The public page behind the link in the persona's profile: its address, texts, and whether it is online. */
export function LinkPagePanel({
  page,
  notify,
  onSaved,
}: {
  page: LinkPage | null;
  notify: Notify;
  onSaved: () => void;
}): JSX.Element {
  const [input, setInput]: State<LinkPage> = useState<LinkPage>(() => {
    const name: string = openPersona()?.name ?? "";
    return page ?? { handle: handleFromName(name), title: name, bio: "", published: false };
  });
  const [error, setError]: State<string | null> = useState<string | null>(null);
  const [busy, run] = useBusy();
  const patch = (changes: Partial<LinkPage>): void => setInput({ ...input, ...changes });
  const base: string = `${location.origin}/p/`;
  const address: string | null = page?.published ? base + page.handle : null;

  function save(event: FormEvent): void {
    event.preventDefault();
    setError(null);
    void run(
      "save",
      async () => {
        const saved: LinkPage = await api<LinkPage>("/api/link-page", { method: "PUT", json: input });
        setInput(saved);
        notify(saved.published ? tr(I18N_KEYS.LINK_PAGE_ONLINE) : tr(I18N_KEYS.SAVED));
        onSaved();
      },
      setError,
    );
  }

  return (
    <Panel title={tr(I18N_KEYS.LINK_PAGE)}>
      {address && (
        <div className={classes.publicLink}>
          <a href={address} target="_blank" rel="noreferrer">
            {address}
          </a>
          <Button
            onClick={() =>
              void copy(address).then(
                () => notify(tr(I18N_KEYS.COPIED)),
                (reason: unknown) => notify(errorMessage(reason), "error"),
              )
            }
          >
            {tr(I18N_KEYS.COPY)}
          </Button>
          <ButtonLink href={address} target="_blank" rel="noreferrer">
            {tr(I18N_KEYS.OPEN)}
          </ButtonLink>
          <p className={classes.small}>{tr(I18N_KEYS.LINK_PAGE_IN_PROFILE)}</p>
        </div>
      )}
      <form className={classes.formFields} noValidate onSubmit={save}>
        {!page && <p className={classes.muted}>{tr(I18N_KEYS.LINK_PAGE_EXPLAINED)}</p>}
        <label>
          {tr(I18N_KEYS.LINK_PAGE_ADDRESS)}
          <span className={classes.address}>
            <span>{base}</span>
            <input
              value={input.handle}
              maxLength={31}
              autoCapitalize="none"
              spellCheck={false}
              onChange={(event) => patch({ handle: event.target.value })}
            />
          </span>
        </label>
        <label>
          {tr(I18N_KEYS.NAME)}
          <input value={input.title} maxLength={60} onChange={(event) => patch({ title: event.target.value })} />
        </label>
        <label>
          {tr(I18N_KEYS.LINK_PAGE_ABOUT)}
          <textarea
            rows={2}
            value={input.bio}
            maxLength={200}
            onChange={(event) => patch({ bio: event.target.value })}
          />
        </label>
        <label className={classes.check}>
          <input
            type="checkbox"
            checked={input.published}
            onChange={(event) => patch({ published: event.target.checked })}
          />
          {tr(I18N_KEYS.LINK_PAGE_PUBLISHED)}
        </label>
        <p className={joinClasses(classes.small, classes.muted)}>{tr(I18N_KEYS.LINK_PAGE_SAYS_AI)}</p>
        {error && <StatusMessage tone="error">{translateExternalText(error)}</StatusMessage>}
        <div className={classes.row}>
          <Button type="submit" variant="primary" disabled={Boolean(busy)}>
            {tr(I18N_KEYS.SAVE)}
          </Button>
        </div>
      </form>
    </Panel>
  );
}
