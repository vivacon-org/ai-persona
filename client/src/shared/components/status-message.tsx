import classes from "@/shared/styles/classes";
import { joinClasses } from "@/shared/styles/join-classes";
import type { CSSProperties, ReactNode, JSX } from "react";
import { I18N_KEYS, tr } from "@/shared/i18n";

export function StatusMessage({
  tone = "empty",
  children,
  style,
}: {
  tone?: "loading" | "empty" | "error";
  children?: ReactNode;
  style?: CSSProperties;
}): JSX.Element {
  const className: string =
    tone === "loading"
      ? joinClasses(classes.muted, classes.statusLabel)
      : tone === "error"
        ? classes.error
        : classes.muted;
  return (
    <p className={className} style={style} role={tone === "error" ? "alert" : "status"}>
      {children ?? (tone === "loading" ? tr(I18N_KEYS.LOADING_ELLIPSIS) : null)}
    </p>
  );
}
