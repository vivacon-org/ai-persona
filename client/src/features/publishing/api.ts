import type { PublicationFormat } from "@/shared/lib/publication-format";
import type { Platform, PublicationStatus, PublishMode } from "@/shared/lib/publication-status";

export type { Platform, PublishMode };

export interface PlatformResult {
  platform: Platform;
  ok: boolean;
  id?: string;
  permalink?: string;
  error?: string;
}

export interface Publication {
  id: string;
  resultIds: string[];
  caption: string;
  hashtags: string[];
  altText: string;
  locationId: string | null;
  collaborators: string[];
  platforms: Platform[];
  mode: PublishMode;
  format?: PublicationFormat | undefined;
  scheduledAt: number | null;
  status: `${PublicationStatus}`;
  results: PlatformResult[];
  publishedAt: number | null;
  createdAt: number;
  updatedAt: number;
}

export interface Check {
  level: "error" | "warn";
  text: string;
}

export interface MetricsRow {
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
}

export const fullCaption = (publication: Pick<Publication, "caption" | "hashtags">) =>
  [publication.caption.trim(), publication.hashtags.map((tag) => "#" + tag).join(" ")].filter(Boolean).join("\n\n");
