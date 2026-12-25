import type { AutopilotRun } from "@/features/autopilot/types";
import { I18N_KEYS, type TranslationKey } from "@/shared/i18n";

export const STEP_LABELS: Record<AutopilotRun["step"], TranslationKey> = {
  trends: I18N_KEYS.STEP_READING_TRENDS,
  idea: I18N_KEYS.STEP_WRITING_IDEA,
  image: I18N_KEYS.STEP_MAKING_PICTURE,
  watermark: I18N_KEYS.STEP_REMOVING_WATERMARK,
  check: I18N_KEYS.STEP_CHECKING_PICTURE,
  video: I18N_KEYS.STEP_MAKING_CLIP,
  video_check: I18N_KEYS.STEP_CHECKING_CLIP,
  post: I18N_KEYS.STEP_WRITING_POST,
};
