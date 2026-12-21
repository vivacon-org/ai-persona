import type { PublicationStatus } from "@/modules/publishing/domain/valueobject/publication-status";

/** Which publications' media IDs to read (all of them when empty). */
export type PublicationAssetFilter = {
  status?: `${PublicationStatus}`;
  notStatus?: `${PublicationStatus}`;
  exceptPublicationId?: string;
};
