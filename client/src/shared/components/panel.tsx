import classes from "@/shared/styles/classes";
import { joinClasses } from "@/shared/styles/join-classes";
import { I18N_KEYS, tr } from "@/shared/i18n";
import type { State } from "@/shared/types";
import { useState, type ReactNode, type JSX } from "react";
import { Surface } from "./surface";
import { Button } from "./button";

export function Panel({
  id,
  title,
  extra,
  keepExtra,
  children,
}: {
  id: string;
  title: string;
  extra?: ReactNode;
  keepExtra?: boolean;
  children: ReactNode;
}): JSX.Element {
  const key: string = "panel." + id;
  const [open, setOpen]: State<boolean> = useState(() => localStorage.getItem(key) !== "closed");
  const toggle: () => void = () => {
    localStorage.setItem(key, open ? "closed" : "open");
    setOpen(!open);
  };
  return (
    <Surface className={joinClasses(classes.foldPanel, open ? "" : classes.closed)}>
      <div className={joinClasses(classes.row, classes.panelHead)}>
        <Button
          className={classes.panelToggle}
          aria-expanded={open}
          title={open ? tr(I18N_KEYS.COLLAPSE) : tr(I18N_KEYS.EXPAND)}
          onClick={toggle}
        >
          <h2>{title}</h2>
        </Button>
        {extra && (open || keepExtra) && (
          <>
            <span className={classes.grow} />
            {extra}
          </>
        )}
      </div>
      <div className={classes.panelBody} hidden={!open}>
        {children}
      </div>
    </Surface>
  );
}
