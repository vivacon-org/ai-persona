import classes from "@/shared/styles/classes";
import type { CSSProperties, ReactNode, JSX } from "react";
import { I18N_KEYS, tr } from "@/shared/i18n";
import { Spinner } from "./spinner";

const TONE_CLASSES: Record<"loading" | "empty" | "error", string> = {
  loading: classes.loadingState,
  empty: classes.emptyState,
  error: classes.error,
};

export function StatusMessage({
  tone = "empty",
  children,
  style,
}: {
  tone?: "loading" | "empty" | "error";
  children?: ReactNode;
  style?: CSSProperties;
}): JSX.Element {
  return (
    <p className={TONE_CLASSES[tone]} style={style} role={tone === "error" ? "alert" : "status"}>
      {tone === "loading" && <Spinner />}
      {children ?? (tone === "loading" ? tr(I18N_KEYS.LOADING_ELLIPSIS) : null)}
    </p>
  );
}
