import type { PublicationFormat } from "./publication-format";

export interface PublishRequest {
  format: PublicationFormat;
  media: { url: string; kind: "image" | "video" }[];
  caption: string;
  altText: string;
  locationId: string | null;
  collaborators: string[];
}
