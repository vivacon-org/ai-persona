import * as I18N_KEYS from "./keys";
import i18next, { type i18n as I18nInstance } from "i18next";
import { initReactI18next } from "react-i18next";
import english from "./en-us.json";
import type { TranslationKey } from "./keys";

export type Language = "en-US" | "vi";
export const languagePreferenceKey: string = "ai-persona.language";

function readLanguage(): Language {
  try {
    return typeof window !== "undefined" && window.localStorage.getItem(languagePreferenceKey) === "vi"
      ? "vi"
      : "en-US";
  } catch {
    return "en-US";
  }
}

const initialLanguage: Language = readLanguage();

export const i18n: I18nInstance = i18next.createInstance();
void i18n.use(initReactI18next).init({
  resources: { "en-US": { translation: english } },
  supportedLngs: ["en-US", "vi"],
  fallbackLng: "en-US",
  lng: "en-US",
  initAsync: false,
  keySeparator: false,
  nsSeparator: false,
  interpolation: { escapeValue: false },
  react: { useSuspense: false },
});

type Interpolation = Record<string, boolean | number | string | null | undefined>;

export function tr(key: TranslationKey, values?: Interpolation): string {
  return i18n.t(key, { ...values });
}

export function translateExternalText(message: string, values?: Interpolation): string {
  return i18n.exists(message) ? i18n.t(message, { ...values, defaultValue: message }) : message;
}

export function locale(): Language {
  return i18n.language === "vi" ? "vi" : "en-US";
}

function setDocumentLanguage(): void {
  if (typeof document !== "undefined") {
    document.documentElement.lang = locale();
    document.title = tr(I18N_KEYS.AI_PERSONA);
  }
}

setDocumentLanguage();
i18n.on("languageChanged", setDocumentLanguage);

export async function changeLanguage(language: Language): Promise<void> {
  if (language === "vi" && !i18n.hasResourceBundle("vi", "translation")) {
    const { default: vietnamese }: { default: Record<string, string> } = await import("./vi.json");
    i18n.addResourceBundle("vi", "translation", vietnamese, true, true);
  }
  await i18n.changeLanguage(language);
  try {
    if (typeof window !== "undefined") window.localStorage.setItem(languagePreferenceKey, language);
  } catch {
    // The active language still works if browser storage is disabled.
  }
}

if (initialLanguage === "vi") void changeLanguage("vi");
