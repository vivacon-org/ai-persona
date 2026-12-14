import { I18N_KEYS, changeLanguage, i18n, locale, tr } from "@/shared/i18n";
import { useId } from "react";
import { useTranslation } from "react-i18next";
import { Icon } from "@/shared/components";

export function LanguageSelect() {
  useTranslation(undefined, { i18n });
  const field: string = useId();
  return (
    <label className="nav-language" htmlFor={field}>
      <span className="nav-language-caption">
        <Icon name="globe" size={16} />
        {tr(I18N_KEYS.LANGUAGE)}
      </span>
      <select
        id={field}
        value={locale()}
        onChange={(event) => void changeLanguage(event.target.value === "vi" ? "vi" : "en-US")}
      >
        <option value="en-US" lang="en-US">
          {tr(I18N_KEYS.ENGLISH_US)}
        </option>
        <option value="vi" lang="vi">
          {tr(I18N_KEYS.TIENG_VIET)}
        </option>
      </select>
    </label>
  );
}
