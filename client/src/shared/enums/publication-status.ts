export type Platform = "instagram" | "facebook";
export type PublishMode = "now" | "schedule" | "manual";

export enum PublicationStatus {
  DRAFT = "draft",
  SCHEDULED = "scheduled",
  PUBLISHING = "publishing",
  PUBLISHED = "published",
  FAILED = "failed",
}
