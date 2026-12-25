import type { PublicationFormat } from "./publication-format";

export type PublishRequest = {
  format: PublicationFormat;
  /** url: for networks that fetch the file themselves. read: for the ones that want its bytes. */
  media: { url: string; kind: "image" | "video"; read: () => Promise<Uint8Array> }[];
  caption: string;
  altText: string;
  locationId: string | null;
  collaborators: string[];
  aiLabel: boolean;
  paidPartnership: boolean;
};
