import {
  type AutopilotSettings,
  DEFAULT_SETTINGS,
  MAX_NOTE,
  MAX_POSTS_A_DAY,
  OFFER_EVERY,
} from "@/modules/autopilot/domain/valueobject/autopilot-settings";
import type { SettingsRepo } from "@/modules/shared/domain/port/settings-repo";
import { asJsonObject } from "@/modules/shared/domain/util/json-object";
import { DomainError } from "@/modules/shared/domain/valueobject/domain-error";
import type { JsonObject } from "@/modules/shared/domain/valueobject/json-value";
import { isTimeZone } from "./slots";

const KEY: string = "autopilot.settings";
const TIME: RegExp = /^([01]\d|2[0-3]):[0-5]\d$/;

/** What the user chose on the Autopilot page. */
export class AutopilotSettingsService {
  constructor(private settingsRepo: SettingsRepo) {}

  /** timeZone: the user's, for as long as nothing is saved. */
  async load(timeZone: string = DEFAULT_SETTINGS.timeZone): Promise<AutopilotSettings> {
    const saved: string | null = await this.settingsRepo.get(KEY);
    if (!saved) return isTimeZone(timeZone) ? { ...DEFAULT_SETTINGS, timeZone } : DEFAULT_SETTINGS;
    try {
      return settingsFrom(asJsonObject(JSON.parse(saved)));
    } catch {
      return DEFAULT_SETTINGS; // off: rather no post than one nobody asked for
    }
  }

  async save(settings: AutopilotSettings): Promise<AutopilotSettings> {
    const clean: AutopilotSettings = checked(settings);
    await this.settingsRepo.set(KEY, JSON.stringify(clean));
    return clean;
  }
}

/** Settings from JSON; what is missing or of the wrong type is the default. */
export function settingsFrom(json: JsonObject): AutopilotSettings {
  const { enabled, approval, media, times, timeZone, platforms, note, presetId, offerEvery } = json;
  const strings = (value: unknown): string[] | null =>
    Array.isArray(value) && value.every((item) => typeof item === "string") ? value : null;
  return checked({
    enabled: enabled === true,
    approval: approval === "auto" ? "auto" : "ask",
    media: media === "videos" || media === "both" ? media : "photos",
    times: strings(times) ?? DEFAULT_SETTINGS.times,
    timeZone: typeof timeZone === "string" ? timeZone : DEFAULT_SETTINGS.timeZone,
    platforms: strings(platforms) ?? [],
    note: typeof note === "string" ? note : "",
    presetId: typeof presetId === "string" && presetId ? presetId : null,
    offerEvery: typeof offerEvery === "number" ? offerEvery : 0,
  });
}

function checked(settings: AutopilotSettings): AutopilotSettings {
  const times: string[] = [...new Set(settings.times)].sort();
  if (!times.length || times.length > MAX_POSTS_A_DAY || !times.every((time) => TIME.test(time)))
    throw new DomainError(`Choose 1 to ${MAX_POSTS_A_DAY} times of the day.`);
  if (!isTimeZone(settings.timeZone)) throw new DomainError("Unknown time zone.");
  const note: string = settings.note.trim();
  if (note.length > MAX_NOTE) throw new DomainError(`Too long: max ${MAX_NOTE} characters`);
  if (!OFFER_EVERY.includes(settings.offerEvery))
    throw new DomainError(`offerEvery must be one of: ${OFFER_EVERY.join(", ")}.`);
  return { ...settings, times, note, platforms: [...new Set(settings.platforms)] };
}
