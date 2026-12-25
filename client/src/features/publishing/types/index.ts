import type { PublicationFormat, Platform, PublicationStatus, PublishMode } from "@/shared/enums";

export type { Platform, PublishMode };

export type PlatformResult = {
  platform: Platform;
  ok: boolean;
  id?: string;
  permalink?: string;
  error?: string;
  /** No clear answer came back: the post may be online, and the user has to say whether it is. */
  unconfirmed?: true;
};

export type Publication = {
  id: string;
  resultIds: string[];
  caption: string;
  hashtags: string[];
  altText: string;
  locationId: string | null;
  collaborators: string[];
  /** Tell the network that the picture or video is AI-generated. */
  aiLabel: boolean;
  /** Tell the network that somebody pays for this post. */
  paidPartnership: boolean;
  /** What this post promotes (Earn). */
  offerId: string | null;
  platforms: Platform[];
  mode: PublishMode;
  format?: PublicationFormat | undefined;
  scheduledAt: number | null;
  status: `${PublicationStatus}`;
  results: PlatformResult[];
  publishedAt: number | null;
  createdAt: number;
  updatedAt: number;
};

export type Check = {
  level: "error" | "warn";
  text: string;
};

export type MetricsRow = {
  publicationId: string;
  at: number;
  mediaId: string | null;
  reach: number | null;
  likes: number | null;
  comments: number | null;
  saved: number | null;
  shares: number | null;
  views: number | null;
  error: string | null;
};
