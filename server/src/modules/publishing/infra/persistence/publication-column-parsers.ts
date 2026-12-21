import type { SqlValue } from "@/modules/shared/infra/persistence/model/database";
import type { Platform } from "@/modules/publishing/domain/valueobject/platform";
import { PublicationFormat } from "@/modules/publishing/domain/valueobject/publication-format";
import { PublicationStatus } from "@/modules/publishing/domain/valueobject/publication-status";
import type { PublishMode } from "@/modules/publishing/domain/valueobject/publish-mode";

// Narrow studio_publications / studio_publication_targets columns to domain types. A value the domain cannot hold
// (an unknown enum value, malformed JSON) throws a clear error instead of travelling on as a lie in the type.

const PUBLISH_MODES: readonly PublishMode[] = ["now", "schedule", "manual"];
const PLATFORMS: readonly Platform[] = ["instagram", "facebook"];
const STATUSES: readonly string[] = Object.values(PublicationStatus);
const FORMATS: readonly string[] = Object.values(PublicationFormat);

function invalid(column: string, publicationId: string, value: SqlValue | undefined): Error {
  return new Error(`Publication ${publicationId}: invalid ${column} ${JSON.stringify(value ?? null)} in the database.`);
}

export function parsePublishMode(value: SqlValue | undefined, publicationId: string): PublishMode {
  const mode: PublishMode | undefined = PUBLISH_MODES.find((known) => known === value);
  if (!mode) throw invalid("mode", publicationId, value);
  return mode;
}

export function parsePublicationStatus(value: SqlValue | undefined, publicationId: string): `${PublicationStatus}` {
  if (typeof value !== "string" || !STATUSES.includes(value)) throw invalid("status", publicationId, value);
  return value as `${PublicationStatus}`; // checked against PublicationStatus's values just above
}

/** format is optional: NULL means none. */
export function parsePublicationFormat(
  value: SqlValue | undefined,
  publicationId: string,
): PublicationFormat | undefined {
  if (value === null || value === undefined) return undefined;
  if (typeof value !== "string" || !FORMATS.includes(value)) throw invalid("format", publicationId, value);
  return value as PublicationFormat; // checked against PublicationFormat's values just above
}

export function parsePlatform(value: SqlValue | undefined, publicationId: string): Platform {
  const platform: Platform | undefined = PLATFORMS.find((known) => known === value);
  if (!platform) throw invalid("platform", publicationId, value);
  return platform;
}

/** A JSON array of strings (hashtags, collaborators); NULL reads as []. */
export function parseStringList(column: string, value: SqlValue | undefined, publicationId: string): string[] {
  if (value === null || value === undefined) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(String(value));
  } catch {
    throw invalid(column, publicationId, value);
  }
  if (!Array.isArray(parsed) || !parsed.every((item): item is string => typeof item === "string")) {
    throw invalid(column, publicationId, value);
  }
  return parsed;
}
