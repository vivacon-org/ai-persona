import type { Platform } from "./platform";
import type { PublishMode } from "./publish-mode";
import type { PublicationFormat } from "./publication-format";

export type PublicationPatch = {
  resultIds?: string[];
  caption?: string;
  hashtags?: string[];
  altText?: string;
  locationId?: string | null;
  collaborators?: string[];
  aiLabel?: boolean;
  paidPartnership?: boolean;
  offerId?: string | null;
  platforms?: Platform[];
  mode?: PublishMode;
  format?: PublicationFormat | null;
  scheduledAt?: number | null;
};
