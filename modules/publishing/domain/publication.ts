export type Platform = "instagram" | "facebook";

export enum PublicationStatus {
  DRAFT = "draft",
  SCHEDULED = "scheduled",
  PUBLISHING = "publishing",
  PUBLISHED = "published",
  FAILED = "failed",
}

export type PublishMode = "now" | "schedule" | "manual";

export enum PublicationFormat {
  PHOTO = "photo",
  REEL = "reel",
  STORY = "story",
  CAROUSEL = "carousel",
}

export interface PlatformResult {
  platform: Platform;
  ok: boolean;
  id?: string;
  permalink?: string;
  error?: string;
}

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

export interface PublicationRepo {
  find(id: string): Promise<Publication | null>;
  list(): Promise<Publication[]>;
  save(p: Publication): Promise<void>;
  saveIfUnchanged(previous: Publication, next: Publication): Promise<boolean>;
  remove(id: string): Promise<void>;
}
