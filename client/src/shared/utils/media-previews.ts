import { I18N_KEYS, tr } from "@/shared/i18n";
import type { MediaItem, PreviewMedia } from "@/shared/types";
import { isVideoFile } from "./media-item";
import { mediaUrl } from "./media-url";

export function postPreviews(media: readonly MediaItem[], originalUrl?: string, postId?: string): PreviewMedia[] {
  return media.map((item, index) => ({
    ...item,
    label: `${item.type === "VIDEO" ? tr(I18N_KEYS.VIDEO) : tr(I18N_KEYS.IMAGE)} ${index + 1}`,
    ...(originalUrl ? { originalUrl } : {}),
    ...(postId && media.length === 1 && item.type === "VIDEO" ? { postId } : {}),
  }));
}

export function resultPreview(file: string, label?: string): PreviewMedia {
  const video: boolean = isVideoFile(file);
  return {
    type: video ? "VIDEO" : "IMAGE",
    url: mediaUrl(file),
    thumbnailUrl: null,
    label: label ?? (video ? tr(I18N_KEYS.FLOW_VIDEO) : tr(I18N_KEYS.FLOW_IMAGE)),
  };
}

export function publicationPreviews(
  ids: readonly string[],
  fileOf: (id: string) => string | undefined,
): (PreviewMedia & { id: string })[] {
  return ids.flatMap((id, index) => {
    const file: string | undefined = fileOf(id);
    return file ? [{ id, ...resultPreview(file, tr(I18N_KEYS.POST_MEDIA_VALUE1, { value1: index + 1 })) }] : [];
  });
}
