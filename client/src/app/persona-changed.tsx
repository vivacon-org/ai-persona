import classes from "./classes";
import type { JSX } from "react";
import { request } from "@/shared/api";
import { Button, Modal } from "@/shared/components";
import { I18N_KEYS, tr } from "@/shared/i18n";
import type { Persona } from "@/shared/types";

/** Over a page whose persona is no longer the open one. What the user typed here stays until they choose. */
export function PersonaChanged({
  shown,
  opened,
  onKept,
}: {
  shown: Persona;
  opened: Persona;
  onKept: () => void;
}): JSX.Element {
  return (
    <Modal title={tr(I18N_KEYS.ANOTHER_PERSONA_IS_OPEN)} onClose={() => {}} dismissible={false}>
      <div className={classes.col} style={{ gap: 14, padding: 20 }}>
        <h2 style={{ margin: 0 }}>{tr(I18N_KEYS.ANOTHER_PERSONA_IS_OPEN)}</h2>
        <p style={{ margin: 0 }}>{tr(I18N_KEYS.OPENED_ANOTHER_TAB_TAB, { value1: opened.name, value2: shown.name })}</p>
        <div className={classes.row}>
          <Button
            variant="primary"
            onClick={() =>
              void request(`/api/personas/${encodeURIComponent(shown.id)}/open`, { method: "POST" }).then(onKept, () =>
                location.reload(),
              )
            }
          >
            {tr(I18N_KEYS.GO_ON_WITH_VALUE1, { value1: shown.name })}
          </Button>
          <Button onClick={() => location.reload()}>{tr(I18N_KEYS.SHOW_VALUE1, { value1: opened.name })}</Button>
        </div>
      </div>
    </Modal>
  );
}
