import { isVideoFile } from "@/modules/shared/domain/valueobject/media-item";
import { PublicationFormat } from "@/modules/publishing/domain/valueobject/publication-format";
import type { Publication } from "@/modules/publishing/domain/entity/publication";

export function publicationFormatOf(
  publication: Pick<Publication, "format" | "resultIds">,
  files: (string | undefined)[],
): PublicationFormat {
  if (publication.format) return publication.format;
  if (publication.resultIds.length > 1) return PublicationFormat.CAROUSEL;
  return files[0] && isVideoFile(files[0]) ? PublicationFormat.REEL : PublicationFormat.PHOTO;
}
