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

/** Server messages that carry names or numbers: the pattern finds them (value1, value2, …), the key says it in the user's language. */
const NAMED_MESSAGES: readonly (readonly [RegExp, TranslationKey])[] = [
  [/^Too many tries\. Wait (\d+) s\.$/, I18N_KEYS.TOO_MANY_TRIES_WAIT],
  [/^Too long: max (\d+) characters$/, I18N_KEYS.SERVER_TEXT_TOO_LONG],
  [/^You can have (\d+) offers\. Delete one first\.$/, I18N_KEYS.SERVER_OFFER_LIMIT],
  [/^None of (\d+) pictures was good enough to become a video\.$/, I18N_KEYS.SERVER_NO_GOOD_PICTURE],
  [/^AI quota used up: (.+)$/, I18N_KEYS.SERVER_QUOTA_USED_UP],
  [/^Connect a provider in Settings → Connections to use this: (.+)\.$/, I18N_KEYS.CONNECT_ONE_OF],
  [
    /^(.+) is chosen for this but is not connected\. Connect it, or choose another provider in Settings → Connections\.$/,
    I18N_KEYS.CHOSEN_NOT_CONNECTED,
  ],
  [
    /^(.+) is not connected\. Connect it in Settings → Connections, or take it off this post\.$/,
    I18N_KEYS.NETWORK_NOT_CONNECTED_POST,
  ],
  [/^(.+) is not connected\. Connect it in Settings → Connections\.$/, I18N_KEYS.NETWORK_NOT_CONNECTED],
  [/^(.+) does not take this kind of post or these files\. Take it off this post\.$/, I18N_KEYS.NETWORK_REFUSES_POST],
  [/^Say first whether this post is already online on (.+)\.$/, I18N_KEYS.SERVER_SAY_IF_ONLINE],
  [/^Connect your browser for (.+) in Settings → Connections\.$/, I18N_KEYS.SERVER_BROWSER_NOT_LINKED],
  [/^(.+) is paused: (.+) Look at its tab, then press Resume in the extension\.$/, I18N_KEYS.SERVER_BROWSER_PAUSED],
  [
    /^No (.+) tab is ready for jobs\. Open it in Chrome and turn on the extension in that tab\.$/,
    I18N_KEYS.SERVER_BROWSER_NO_TAB,
  ],
  [/^The limit of (\d+) jobs in 24 hours is reached for (.+)\.$/, I18N_KEYS.SERVER_BROWSER_LIMIT],
  [/^(.+) did not start in time\. Look at its tab, then try again\.$/, I18N_KEYS.SERVER_BROWSER_LATE],
  [/^(.+) tab connected, (\d+) of (\d+) jobs used in 24 hours$/, I18N_KEYS.SERVER_BROWSER_READY],
];

export function translateExternalText(message: string, values?: Interpolation): string {
  if (i18n.exists(message)) return i18n.t(message, { ...values, defaultValue: message });
  for (const [pattern, key] of NAMED_MESSAGES) {
    const found: string[] | undefined = pattern.exec(message)?.slice(1);
    if (found) return tr(key, Object.fromEntries(found.map((value, index) => [`value${index + 1}`, value])));
  }
  return message;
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
