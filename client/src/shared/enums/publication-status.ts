/** A network's id. Which ones exist is up to the server's plugins; names come with the status. */
export type Platform = string;
export type PublishMode = "now" | "schedule" | "manual";

export enum PublicationStatus {
  DRAFT = "draft",
  SCHEDULED = "scheduled",
  PUBLISHING = "publishing",
  PUBLISHED = "published",
  FAILED = "failed",
}
