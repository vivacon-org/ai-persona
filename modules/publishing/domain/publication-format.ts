import { isVideoFile } from "../../shared/domain/media";
import { PublicationFormat, type Publication } from "./publication";

export function publicationFormatOf(publication: Pick<Publication, "format" | "resultIds">, files: (string | undefined)[]): PublicationFormat {
  if (publication.format) return publication.format;
  if (publication.resultIds.length > 1) return PublicationFormat.CAROUSEL;
  return files[0] && isVideoFile(files[0]) ? PublicationFormat.REEL : PublicationFormat.PHOTO;
}
