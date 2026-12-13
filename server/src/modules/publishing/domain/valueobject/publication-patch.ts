import type { Platform } from "./platform";
import type { PublishMode } from "./publish-mode";
import type { PublicationFormat } from "./publication-format";

export interface PublicationPatch {
  resultIds?: string[];
  caption?: string;
  hashtags?: string[];
  altText?: string;
  locationId?: string | null;
  collaborators?: string[];
  platforms?: Platform[];
  mode?: PublishMode;
  format?: PublicationFormat | null;
  scheduledAt?: number | null;
}
