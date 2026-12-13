import type { PlatformResult } from "../valueobject/platform-result";
import type { PublicationFormat } from "../valueobject/publication-format";
import type { Platform } from "../valueobject/platform";
import type { PublicationStatus } from "../valueobject/publication-status";
import type { PublishMode } from "../valueobject/publish-mode";

/** A post for her accounts: one image or a carousel. */
export interface Publication {
  id: string;
  resultIds: string[]; // image order
  caption: string;
  hashtags: string[];
  altText: string;
  locationId: string | null;
  collaborators: string[];
  platforms: Platform[];
  mode: PublishMode;
  format?: PublicationFormat;
  scheduledAt: number | null;
  status: `${PublicationStatus}`;
  results: PlatformResult[];
  publishedAt: number | null;
  createdAt: number;
  updatedAt: number;
}
