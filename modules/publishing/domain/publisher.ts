import type { Platform, PlatformResult, PublicationFormat } from "./publication";

export interface PublishRequest {
  format: PublicationFormat;
  media: { url: string; kind: "image" | "video" }[];
  caption: string;
  altText: string;
  locationId: string | null;
  collaborators: string[];
}

export interface Publisher {
  readonly platform: Platform;
  publish(req: PublishRequest): Promise<PlatformResult>;
}
