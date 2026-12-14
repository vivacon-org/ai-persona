import { I18N_KEYS, tr } from "@/shared/i18n";
import { isVideoFile, mediaUrl } from "@/shared/utils";

export function ResultMedia({ file, alt = "" }: { file: string; alt?: string }) {
  return isVideoFile(file) ? (
    <video
      src={mediaUrl(file)}
      controls
      muted
      playsInline
      loop
      preload="metadata"
      aria-label={alt || tr(I18N_KEYS.FLOW_VIDEO)}
    />
  ) : (
    <img src={mediaUrl(file)} alt={alt} />
  );
}
