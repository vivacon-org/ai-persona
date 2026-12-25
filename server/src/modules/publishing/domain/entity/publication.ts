import type { PlatformResult } from "@/modules/publishing/domain/valueobject/platform-result";
import type { PublicationFormat } from "@/modules/publishing/domain/valueobject/publication-format";
import type { Platform } from "@/modules/publishing/domain/valueobject/platform";
import type { PublicationStatus } from "@/modules/publishing/domain/valueobject/publication-status";
import type { PublishMode } from "@/modules/publishing/domain/valueobject/publish-mode";

/** A post for her accounts: one image or a carousel. */
export type Publication = {
  id: string;
  resultIds: string[]; // image order
  caption: string;
  hashtags: string[];
  altText: string;
  locationId: string | null;
  collaborators: string[];
  /** Tell the networks that the media is AI-generated. */
  aiLabel: boolean;
  /** Tell the networks that a brand paid for the post. */
  paidPartnership: boolean;
  /** The offer the post promotes. */
  offerId: string | null;
  platforms: Platform[];
  mode: PublishMode;
  format?: PublicationFormat;
  scheduledAt: number | null;
  status: `${PublicationStatus}`;
  results: PlatformResult[];
  publishedAt: number | null;
  createdAt: number;
  updatedAt: number;
  /** Optimistic-lock token: bumped by every write, compared by saveIfUnchanged. 0 for a new post. */
  version: number;
};
