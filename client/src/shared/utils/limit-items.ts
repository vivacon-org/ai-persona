import { I18N_KEYS, locale, tr } from "@/shared/i18n";
import type { Status, LimitItem } from "@/shared/types";

/** Connections and quotas in one list, used by Today (only the ones that need attention) and Settings (all). */
export function limitItems(status: Status): LimitItem[] {
  const levelOf: (used: number, max: number) => LimitItem["level"] = (used: number, max: number): LimitItem["level"] =>
    used / max >= 0.9 ? "bad" : used / max >= 0.75 ? "warn" : "ok";
  const resetTime: string = new Date(status.quotaResetsAt).toLocaleTimeString(locale(), {
    hour: "2-digit",
    minute: "2-digit",
  });
  return [
    {
      name: tr(I18N_KEYS.META_API),
      short: tr(I18N_KEYS.META),
      unit: "%",
      used: status.metaUsage,
      max: 100,
      level: !status.meta || status.metaPausedUntil ? "bad" : levelOf(status.metaUsage, 100),
      state: !status.meta
        ? tr(I18N_KEYS.NOT_CONNECTED_META_ACCESS)
        : status.metaPausedUntil
          ? tr(I18N_KEYS.PAUSED_UNTIL_VALUE1, { value1: new Date(status.metaPausedUntil).toLocaleTimeString(locale()) })
          : tr(I18N_KEYS.CONNECTED),
      note: tr(I18N_KEYS.APP_USAGE_LAST_HOUR),
    },
    ...status.geminiUsage.map((usage): LimitItem => ({
      name: usage.model,
      short: usage.model.replace("gemini-", ""),
      used: usage.used,
      ...(usage.limit ? { max: usage.limit.rpd } : {}),
      level: !status.gemini ? "bad" : usage.limit ? levelOf(usage.used, usage.limit.rpd) : "ok",
      state: !status.gemini ? tr(I18N_KEYS.NOT_CONNECTED_GEMINI_API) : tr(I18N_KEYS.CONNECTED),
      note: tr(I18N_KEYS.CALLS_TODAY_RESETS_MIDNIGHT, {
        value1: usage.limit ? tr(I18N_KEYS.MAX_VALUE1_PER_MINUTE, { value1: usage.limit.rpm }) : "",
        value2: resetTime,
      }),
    })),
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
