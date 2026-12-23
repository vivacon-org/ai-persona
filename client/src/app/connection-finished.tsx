import classes from "./classes";
import type { JSX } from "react";
import { useTranslation } from "react-i18next";
import { I18N_KEYS, i18n, tr } from "@/shared/i18n";

/** What the sign-in window shows when the browser does not let it close itself. */
export function ConnectionFinished(): JSX.Element {
  useTranslation(undefined, { i18n });
  return (
    <main className={classes.loginPage}>
      <p>{tr(I18N_KEYS.CLOSE_THIS_WINDOW)}</p>
    </main>
  );
}
