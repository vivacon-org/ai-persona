import classes from "@/features/settings/styles/classes";
import type { JSX, ReactNode } from "react";
import { Icon } from "@/shared/components";
import { joinClasses } from "@/shared/styles/join-classes";

/** One line of the Account panel: what it is, a short explanation, and the buttons that open its dialogs. */
export function AccountRow({
  icon,
  title,
  badge,
  hint,
  children,
}: {
  icon: string;
  title: string;
  badge?: ReactNode;
  hint: string;
  children: ReactNode;
}): JSX.Element {
  return (
    <li>
      <span className={classes.accountIcon}>
        <Icon name={icon} />
      </span>
      <div className={classes.accountRowText}>
        <h3>
          {title} {badge}
        </h3>
        <p className={joinClasses(classes.small, classes.muted)}>{hint}</p>
      </div>
      <div className={classes.row}>{children}</div>
    </li>
  );
}
