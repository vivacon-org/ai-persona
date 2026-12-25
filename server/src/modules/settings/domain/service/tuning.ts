import type { Config } from "@/modules/shared/domain/valueobject/config";
import type { SettingsRepo } from "@/modules/shared/domain/port/settings-repo";
import { AuthError } from "@/modules/shared/domain/valueobject/auth-error";
import type { TuningDef } from "@/modules/settings/domain/valueobject/tuning-def";
import type { TuningEntry } from "@/modules/settings/domain/valueobject/tuning-entry";

const hours: { value: string; label: string }[] = [
  ["0", "Off (only the Refresh button)"],
  ["1", "Every hour"],
  ["2", "Every 2 h"],
  ["3", "Every 3 h"],
  ["6", "Every 6 h"],
  ["12", "Every 12 h"],
  ["24", "Once a day"],
].map(([value, label]) => ({ value: value ?? "0", label: label ?? "" }));
const numberChoices: (...counts: number[]) => { value: string; label: string }[] = (...counts: number[]) =>
  counts.map((count) => ({ value: String(count), label: String(count) }));

const TUNING: TuningDef[] = [
  {
    key: "model1",
    label: "Model tried first",
    group: "ai",
    kind: "model",
    help: "Writes prompts and captions. A fast, cheap model is best here.",
  },
  {
    key: "model1Rpm",
    label: "Its limit per minute",
    group: "ai",
    kind: "number",
    min: 1,
    max: 1000,
    help: "Copy from aistudio.google.com/rate-limit (RPM).",
  },
  {
    key: "model1Rpd",
    label: "Its limit per day",
    group: "ai",
    kind: "number",
    min: 1,
    max: 100000,
    help: "Copy from aistudio.google.com/rate-limit (RPD).",
  },
  {
    key: "model2",
    label: "Model tried next",
    group: "ai",
    kind: "model",
    optional: true,
    help: "Used when the first model's daily quota is used up.",
  },
  {
    key: "model2Rpm",
    label: "Its limit per minute",
    group: "ai",
    kind: "number",
    min: 1,
    max: 1000,
    help: "RPM of the second model.",
  },
  {
    key: "model2Rpd",
    label: "Its limit per day",
    group: "ai",
    kind: "number",
    min: 1,
    max: 100000,
    help: "RPD of the second model.",
  },
  {
    key: "mediaQuality",
    label: "Pictures and videos",
    group: "ai",
    kind: "choice",
    choices: [
      { value: "standard", label: "Standard" },
      { value: "best", label: "Best (costs more)" },
    ],
    help: "Best uses the strongest models of the image and video AI you connected. The provider bills your own key.",
  },
  {
    key: "accountEveryHours",
    label: "Check accounts",
    group: "trends",
    kind: "choice",
    choices: hours,
    help: "Accounts are quick to read (about 1 s each).",
  },
  {
    key: "hashtagEveryHours",
    label: "Check hashtags",
    group: "trends",
    kind: "choice",
    choices: hours,
    help: "Hashtags are slow to read and use the 30-per-week budget.",
  },
  {
    key: "accountPage",
    label: "Posts per account check",
    group: "trends",
    kind: "choice",
    choices: numberChoices(6, 8, 10, 12, 15, 20, 25),
    help: "Fewer posts = lighter on the network's rate limit.",
  },
  {
    key: "hashtagPage",
    label: "Posts per hashtag check",
    group: "trends",
    kind: "choice",
    choices: numberChoices(4, 6, 8, 10, 15, 20, 25),
    help: "Fewer posts = lighter on the network's rate limit.",
  },
  {
    key: "accountPriority",
    label: "Account posts rank higher by",
    group: "trends",
    kind: "choice",
    choices: [1, 1.5, 2, 3, 5].map((multiplier) => ({
      value: String(multiplier),
      label: multiplier === 1 ? "Same as hashtags" : `${multiplier}×`,
    })),
    help: "Posts from accounts you chose come first in Trends.",
  },
];

export type TuningValues = Record<string, string>;

/** Reads the current value of each setting out of the running config. */
function fromConfig(config: Config): TuningValues {
  const [model1 = "", model2 = ""]: string[] = config.gemini.textModels;
  const limitOf: (model: string) => { rpm: number; rpd: number } = (model: string) =>
    config.gemini.limits[model] ?? { rpm: 5, rpd: 100 };
  return {
    model1,
    model1Rpm: String(limitOf(model1).rpm),
    model1Rpd: String(limitOf(model1).rpd),
    model2,
    model2Rpm: String(model2 ? limitOf(model2).rpm : 5),
    model2Rpd: String(model2 ? limitOf(model2).rpd : 100),
    mediaQuality: config.media.quality,
    accountEveryHours: String(config.trends.accountEveryHours),
    hashtagEveryHours: String(config.trends.hashtagEveryHours),
    accountPage: String(config.trends.accountPage),
    hashtagPage: String(config.trends.hashtagPage),
    accountPriority: String(config.trends.accountPriority),
  };
}

/** App settings saved in the database (not in .env). apply() changes the running config objects in place: no restart. */
export class TuningService {
  private defaults: TuningValues;
  private loadedAt: number = 0;
  constructor(
    private settingsRepo: SettingsRepo,
    private config: Config,
    private apply: () => void,
    private now: () => number = Date.now,
  ) {
    this.defaults = fromConfig(config);
  }

  /** One database read for all settings. */
  async load(): Promise<void> {
    const saved: Record<string, string> = await this.settingsRepo.list("tune.");
    const values: { [x: string]: string } = { ...this.defaults };
    for (const def of TUNING) {
      const val: string | undefined = saved["tune." + def.key];
      if (val !== undefined) values[def.key] = val;
    }
    this.loadedAt = this.now();
    this.write(values);
  }

  /** What the persona changed, as stored (a setting left at its default is not in it). */
  saved(): Promise<Record<string, string>> {
    return this.settingsRepo.list("tune.");
  }

  /** Takes over another persona's changes (from its saved()). */
  async adopt(saved: Readonly<Record<string, string>>): Promise<void> {
    for (const def of TUNING) {
      const value: string | undefined = saved["tune." + def.key];
      if (value !== undefined) await this.settingsRepo.set("tune." + def.key, value);
    }
    await this.load();
  }

  /** Reloads when older than maxAgeMs: a change made in one copy of the app reaches the others (Cloudflare runs several). */
  async refresh(maxAgeMs = 30_000): Promise<void> {
    if (this.now() - this.loadedAt >= maxAgeMs) await this.load();
  }

  values(): TuningValues {
    return fromConfig(this.config);
  }

  list(models: string[]): TuningEntry[] {
    const values: TuningValues = this.values();
    return TUNING.map((def) => ({
      ...def,
      choices:
        def.kind === "model"
          ? [
              ...(def.optional ? [{ value: "", label: "None" }] : []),
              ...[...new Set([...models, values[def.key]].filter(Boolean))]
                .sort()
                .map((model) => ({ value: model, label: model })),
            ]
          : def.choices,
      value: values[def.key],
      default: this.defaults[def.key],
    }));
  }

  /** models: the model names Gemini offers right now (empty when that could not be read). */
  async set(key: string, raw: string, models: string[]): Promise<void> {
    const def: TuningDef | undefined = TUNING.find((item) => item.key === key);
    if (!def) throw new AuthError("Unknown setting", 400);
    const value: string = String(raw).trim();
    const values: TuningValues = this.values();
    if (def.kind === "number") {
      const parsed: number = Number(value);
      if (!Number.isInteger(parsed) || parsed < def.min! || parsed > def.max!)
        throw new AuthError(`${def.label}: a whole number from ${def.min} to ${def.max}`, 400);
    } else if (def.kind === "choice") {
      if (!def.choices!.some((choice) => choice.value === value))
        throw new AuthError(`${def.label}: not one of the choices`, 400);
    } else {
      if (!(def.optional && value === "") && !(models.length ? models.includes(value) : value === values[key]))
        throw new AuthError(
          models.length
            ? `${value} is not a Gemini model this key can use`
            : "Could not read Gemini's model list: check the API key",
          400,
        );
      const other: string | undefined = key === "model1" ? values.model2 : values.model1;
      if (value && value === other) throw new AuthError("Pick two different models", 400);
    }
    await this.settingsRepo.set("tune." + key, value);
    this.write({ ...values, [key]: value });
  }

  private write(values: TuningValues) {
    const config: Config = this.config;
    const models: string[] = [values.model1, values.model2].filter((model): model is string => Boolean(model));
    config.gemini.textModels.splice(0, config.gemini.textModels.length, ...models); // same array object: the writer keeps a reference
    for (const key of Object.keys(config.gemini.limits)) delete config.gemini.limits[key]; // same object: the rate limiter keeps a reference
    if (values.model1)
      config.gemini.limits[values.model1] = { rpm: Number(values.model1Rpm), rpd: Number(values.model1Rpd) };
    if (values.model2)
      config.gemini.limits[values.model2] = { rpm: Number(values.model2Rpm), rpd: Number(values.model2Rpd) };
    config.media.quality = values.mediaQuality === "best" ? "best" : "standard"; // same object: the plugins read it
    Object.assign(config.trends, {
      accountEveryHours: Number(values.accountEveryHours),
      hashtagEveryHours: Number(values.hashtagEveryHours),
      accountPage: Number(values.accountPage),
      hashtagPage: Number(values.hashtagPage),
      accountPriority: Number(values.accountPriority),
    });
    this.apply();
  }
}
