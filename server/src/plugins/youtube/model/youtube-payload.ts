import type { JsonObject } from "@/modules/shared/domain/valueobject/json-value";

export type YoutubePayload = JsonObject & {
  id?: string;
  items?: JsonObject[];
  nextPageToken?: string;
};

export type YoutubeVideoMetadata = {
  snippet: { title: string; description: string; categoryId?: string; tags?: string[] };
  status: {
    privacyStatus: "private" | "unlisted" | "public";
    selfDeclaredMadeForKids?: boolean;
    containsSyntheticMedia?: boolean;
  };
  paidProductPlacementDetails?: { hasPaidProductPlacement: boolean };
};
