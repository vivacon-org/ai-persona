import { I18N_KEYS, changeLanguage, i18n, locale, tr, type Language, type TranslationKey } from "@/shared/i18n";
import { useTranslation } from "react-i18next";
import { AppDropdown, type AppDropdownOption } from "@/shared/components";
import type { JSX } from "react";

const LANGUAGE_OPTIONS: Record<Language, { label: TranslationKey; shortCode: string }> = {
  "en-US": { label: I18N_KEYS.ENGLISH_US, shortCode: "US" },
  vi: { label: I18N_KEYS.TIENG_VIET, shortCode: "VN" },
};
const LANGUAGES: Language[] = Object.keys(LANGUAGE_OPTIONS) as Language[];

export function LanguageSelect(): JSX.Element {
  useTranslation(undefined, { i18n });
  const options: AppDropdownOption<Language>[] = LANGUAGES.map((language) => ({
    value: language,
    label: tr(LANGUAGE_OPTIONS[language].label),
    compactLabel: LANGUAGE_OPTIONS[language].shortCode,
    lang: language,
  }));
  return (
    <AppDropdown
      icon="globe"
      label={tr(I18N_KEYS.LANGUAGE)}
      options={options}
      value={locale()}
      onChange={changeLanguage}
    />
  );
}
