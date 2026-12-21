import { useState, type JSX } from "react";
import { AppDropdown } from "@/shared/components";
import { I18N_KEYS, tr } from "@/shared/i18n";
import type { State } from "@/shared/types";
import { readTheme, saveTheme, type Theme } from "./theme";

export function ThemeSelect(): JSX.Element {
  const [theme, setTheme]: State<Theme> = useState(readTheme);
  return (
    <AppDropdown
      label={tr(I18N_KEYS.THEME)}
      value={theme}
      options={[
        { value: "default", label: tr(I18N_KEYS.THEME_DEFAULT), icon: "theme" },
        { value: "light", label: tr(I18N_KEYS.LIGHT), icon: "sun" },
        { value: "dark", label: tr(I18N_KEYS.DARK), icon: "moon" },
      ]}
      onChange={(nextTheme) => {
        saveTheme(nextTheme);
        setTheme(nextTheme);
      }}
    />
  );
}
