import { WatermarkItemStatus, type WatermarkItemView } from "@/features/watermark/types";
import type { BadgeTone } from "@/shared/components";
import { I18N_KEYS, type TranslationKey } from "@/shared/i18n";

export const ITEM_BADGE: Record<WatermarkItemView["status"], { label: TranslationKey; cls: BadgeTone }> = {
  [WatermarkItemStatus.READY]: { label: I18N_KEYS.READY, cls: "light" },
  [WatermarkItemStatus.QUEUED]: { label: I18N_KEYS.QUEUED, cls: "draft" },
  [WatermarkItemStatus.RUNNING]: { label: I18N_KEYS.IN_PROGRESS, cls: "scheduled" },
  [WatermarkItemStatus.COMPLETED]: { label: I18N_KEYS.DONE, cls: "published" },
  [WatermarkItemStatus.FAILED]: { label: I18N_KEYS.FAILED, cls: "failed" },
  [WatermarkItemStatus.CANCELLED]: { label: I18N_KEYS.STOPPED, cls: "draft" },
};
