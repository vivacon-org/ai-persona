import { I18N_KEYS, locale, tr } from "@/shared/i18n";
import type { LimitItem, Service, Status } from "@/shared/types";
import { FEATURE_NAMES, featureProblem } from "./features";

function levelOf(used: number, max: number): LimitItem["level"] {
  return used / max >= 0.9 ? "bad" : used / max >= 0.75 ? "warn" : "ok";
}

/** Connections and quotas in one list, used by Today (only the ones that need attention) and Settings (all). */
export function limitItems(status: Status): LimitItem[] {
  const resetTime: string = new Date(status.quotaResetsAt).toLocaleTimeString(locale(), {
    hour: "2-digit",
    minute: "2-digit",
  });
  return [
    ...status.capabilities.flatMap((feature): LimitItem[] => {
      const problem: string | null = featureProblem(feature);
      const name: string = tr(FEATURE_NAMES[feature.id]);
      return problem
        ? [
            {
              name,
              short: name,
              level: "bad",
              state: tr(I18N_KEYS.FEATURE_NOT_READY),
              note: problem,
              feature: feature.id,
            },
          ]
        : [];
    }),
    ...status.services.flatMap((service) => serviceItems(service, resetTime)),
    {
      name: tr(I18N_KEYS.HASHTAGS),
      short: tr(I18N_KEYS.HASHTAGS),
      used: status.hashtagsThisWeek,
      max: 30,
      level: levelOf(status.hashtagsThisWeek, 30),
      state: tr(I18N_KEYS.INSTAGRAM_LIMIT),
      note: tr(I18N_KEYS.WEEKLY_HASHTAG_USAGE),
    },
    {
      name: tr(I18N_KEYS.AUTO_PUBLISHING),
      short: "auto-publish",
      level: "ok",
      state: tr(status.autoPublish ? I18N_KEYS.ON : I18N_KEYS.OFF),
      enabled: status.autoPublish,
      note: status.autoPublish ? tr(I18N_KEYS.SCHEDULED_POSTS_SENT_APP) : tr(I18N_KEYS.NEEDS_PUBLIC_IMAGE_LINK),
    },
  ];
}

/** How much of one connected integration's limits is used. */
function serviceItems({ id, name, connected, usage }: Service, resetTime: string): LimitItem[] {
  if (!connected || !usage) return [];
  const items: LimitItem[] = usage.models.map((model): LimitItem => ({
    service: id,
    name: model.model,
    short: model.model,
    used: model.used,
    ...(model.limit ? { max: model.limit.rpd } : {}),
    level: model.limit ? levelOf(model.used, model.limit.rpd) : "ok",
    state: tr(I18N_KEYS.CONNECTED),
    note: tr(I18N_KEYS.CALLS_TODAY_RESETS_MIDNIGHT, {
      value1: model.limit ? tr(I18N_KEYS.MAX_VALUE1_PER_MINUTE, { value1: model.limit.rpm }) : "",
      value2: resetTime,
    }),
  }));
  if (usage.percent !== null)
    items.unshift({
      service: id,
      name,
      short: name,
      unit: "%",
      used: usage.percent,
      max: 100,
      level: usage.pausedUntil ? "bad" : levelOf(usage.percent, 100),
      state: usage.pausedUntil
        ? tr(I18N_KEYS.PAUSED_UNTIL_VALUE1, { value1: new Date(usage.pausedUntil).toLocaleTimeString(locale()) })
        : tr(I18N_KEYS.CONNECTED),
      note: tr(I18N_KEYS.APP_USAGE_LAST_HOUR),
    });
  return items;
}
