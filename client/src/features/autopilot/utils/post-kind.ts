import { I18N_KEYS, tr } from "@/shared/i18n";

/** What a post with this many pictures and clips is called. */
export function postKind(count: number, video: boolean): string {
  if (count > 1) return tr(I18N_KEYS.CAROUSEL_VALUE1, { value1: count });
  return tr(video ? I18N_KEYS.REEL : I18N_KEYS.PHOTO);
}
