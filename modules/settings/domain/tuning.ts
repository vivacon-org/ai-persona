import type { Config } from "../../shared/domain/config";
import type { SettingsStore } from "../../shared/domain/settings-store";
import { AuthError } from "./auth";

/** One setting the user can change in the app. Values are always one of the choices, or a number inside min..max. */
export interface TuningDef {
  key: string;
  label: string;
  group: "ai" | "trends";
  help: string;
  kind: "model" | "choice" | "number";
  choices?: { value: string; label: string }[];
  min?: number;
  max?: number;
  /** The second model may be "none". */
  optional?: boolean;
}

const hours = [["0", "Off (only the Refresh button)"], ["1", "Every hour"], ["2", "Every 2 h"], ["3", "Every 3 h"], ["6", "Every 6 h"], ["12", "Every 12 h"], ["24", "Once a day"]]
  .map(([value, label]) => ({ value, label }));
const n = (...xs: number[]) => xs.map((x) => ({ value: String(x), label: String(x) }));

export const TUNING: TuningDef[] = [
  { key: "model1", label: "Model tried first", group: "ai", kind: "model", help: "Writes prompts and captions. A fast, cheap model is best here." },
  { key: "model1Rpm", label: "Its limit per minute", group: "ai", kind: "number", min: 1, max: 1000, help: "Copy from aistudio.google.com/rate-limit (RPM)." },
  { key: "model1Rpd", label: "Its limit per day", group: "ai", kind: "number", min: 1, max: 100000, help: "Copy from aistudio.google.com/rate-limit (RPD)." },
  { key: "model2", label: "Model tried next", group: "ai", kind: "model", optional: true, help: "Used when the first model's daily quota is used up." },
  { key: "model2Rpm", label: "Its limit per minute", group: "ai", kind: "number", min: 1, max: 1000, help: "RPM of the second model." },
  { key: "model2Rpd", label: "Its limit per day", group: "ai", kind: "number", min: 1, max: 100000, help: "RPD of the second model." },
  { key: "accountEveryHours", label: "Check accounts", group: "trends", kind: "choice", choices: hours, help: "Accounts are cheap at Meta (about 1 s each)." },
  { key: "hashtagEveryHours", label: "Check hashtags", group: "trends", kind: "choice", choices: hours, help: "Hashtags are slow at Meta and use the 30-per-week budget." },
  { key: "accountPage", label: "Posts per account check", group: "trends", kind: "choice", choices: n(6, 8, 10, 12, 15, 20, 25), help: "Fewer posts = lighter on Meta's rate limit." },
  { key: "hashtagPage", label: "Posts per hashtag check", group: "trends", kind: "choice", choices: n(4, 6, 8, 10, 15, 20, 25), help: "Fewer posts = lighter on Meta's rate limit." },
  { key: "accountPriority", label: "Account posts rank higher by", group: "trends", kind: "choice",
    choices: [1, 1.5, 2, 3, 5].map((x) => ({ value: String(x), label: x === 1 ? "Same as hashtags" : `${x}×` })), help: "Posts from accounts you chose come first in Trends." },
];

export type TuningValues = Record<string, string>;

/** Reads the current value of each setting out of the running config. */
function fromConfig(c: Config): TuningValues {
  const [m1 = "", m2 = ""] = c.gemini.textModels;
  const lim = (m: string) => c.gemini.limits[m] ?? { rpm: 5, rpd: 100 };
  return {
    model1: m1, model1Rpm: String(lim(m1).rpm), model1Rpd: String(lim(m1).rpd),
    model2: m2, model2Rpm: String(m2 ? lim(m2).rpm : 5), model2Rpd: String(m2 ? lim(m2).rpd : 100),
    accountEveryHours: String(c.trends.accountEveryHours), hashtagEveryHours: String(c.trends.hashtagEveryHours),
    accountPage: String(c.trends.accountPage), hashtagPage: String(c.trends.hashtagPage), accountPriority: String(c.trends.accountPriority),
  };
}

/** App settings saved in the database (not in .env). apply() changes the running config objects in place: no restart. */
export class TuningStore {
  private defaults: TuningValues;
  private loadedAt = 0;
  constructor(private settings: SettingsStore, private config: Config, private apply: () => void, private now: () => number = Date.now) {
    this.defaults = fromConfig(config);
  }

  /** One database read for all settings. */
  async load() {
    const saved = await this.settings.list("tune.");
    const v = { ...this.defaults };
    for (const d of TUNING) if (saved["tune." + d.key] !== undefined) v[d.key] = saved["tune." + d.key];
    this.loadedAt = this.now();
    this.write(v);
  }

  /** Reloads when older than maxAgeMs: a change made in one copy of the app reaches the others (Cloudflare runs several). */
  async refresh(maxAgeMs = 30_000) {
    if (this.now() - this.loadedAt >= maxAgeMs) await this.load();
  }

  values(): TuningValues {
    return fromConfig(this.config);
  }

  list(models: string[]) {
    const v = this.values();
    return TUNING.map((d) => ({
      ...d,
      choices: d.kind === "model"
        ? [...(d.optional ? [{ value: "", label: "None" }] : []), ...[...new Set([...models, v[d.key]].filter(Boolean))].sort().map((m) => ({ value: m, label: m }))]
        : d.choices,
      value: v[d.key],
      default: this.defaults[d.key],
    }));
  }

  /** models: the model names Gemini offers right now (empty when that could not be read). */
  async set(key: string, raw: string, models: string[]) {
    const d = TUNING.find((x) => x.key === key);
    if (!d) throw new AuthError("Unknown setting", 400);
    const value = String(raw).trim();
    const v = this.values();
    if (d.kind === "number") {
      const x = Number(value);
      if (!Number.isInteger(x) || x < d.min! || x > d.max!) throw new AuthError(`${d.label}: a whole number from ${d.min} to ${d.max}`, 400);
    } else if (d.kind === "choice") {
      if (!d.choices!.some((c) => c.value === value)) throw new AuthError(`${d.label}: not one of the choices`, 400);
    } else {
      if (!(d.optional && value === "") && !(models.length ? models.includes(value) : value === v[key]))
        throw new AuthError(models.length ? `${value} is not a Gemini model this key can use` : "Could not read Gemini's model list: check the API key", 400);
      const other = key === "model1" ? v.model2 : v.model1;
      if (value && value === other) throw new AuthError("Pick two different models", 400);
    }
    await this.settings.set("tune." + key, value);
    this.write({ ...v, [key]: value });
  }

  private write(v: TuningValues) {
    const c = this.config;
    const models = [v.model1, v.model2].filter(Boolean);
    c.gemini.textModels.splice(0, c.gemini.textModels.length, ...models); // same array object: the writer keeps a reference
    for (const k of Object.keys(c.gemini.limits)) delete c.gemini.limits[k]; // same object: the rate limiter keeps a reference
    c.gemini.limits[v.model1] = { rpm: Number(v.model1Rpm), rpd: Number(v.model1Rpd) };
    if (v.model2) c.gemini.limits[v.model2] = { rpm: Number(v.model2Rpm), rpd: Number(v.model2Rpd) };
    Object.assign(c.trends, {
      accountEveryHours: Number(v.accountEveryHours), hashtagEveryHours: Number(v.hashtagEveryHours),
      accountPage: Number(v.accountPage), hashtagPage: Number(v.hashtagPage), accountPriority: Number(v.accountPriority),
    });
    this.apply();
  }
}
