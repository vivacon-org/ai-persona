import classes from "./classes";
import type { JSX } from "react";
import { openPersona, switchPersona } from "@/shared/api";
import { AppDropdown } from "@/shared/components";
import { I18N_KEYS, tr } from "@/shared/i18n";
import type { Notify, Persona, Tab } from "@/shared/types";
import { errorMessage } from "@/shared/utils";

const NEW: string = "new";

/** Which persona the whole app shows. Only there when the account has several. */
export function PersonaSelect({
  personas,
  notify,
  go,
}: {
  personas: Persona[];
  notify: Notify;
  go: (tab: Tab) => void;
}): JSX.Element | null {
  if (personas.length < 2) return null;
  return (
    <div className={classes.navPersona}>
      <AppDropdown
        label={tr(I18N_KEYS.CHOOSE_A_PERSONA)}
        icon="persona"
        value={openPersona()?.id ?? ""}
        options={[
          ...personas.map(({ id, name }) => ({ value: id, label: name, compactLabel: name })),
          { value: NEW, label: `+ ${tr(I18N_KEYS.NEW_PERSONA)}` },
        ]}
        onChange={(id) =>
          id === NEW
            ? go("setup")
            : void switchPersona(id).catch((error: unknown) => notify(errorMessage(error), "error"))
        }
      />
    </div>
  );
}
