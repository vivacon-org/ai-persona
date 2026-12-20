import { normalizeName } from "@/modules/shared/domain/valueobject/instagram-name";

export type SourceKind = "account" | "hashtag";

export type Source = {
  id: string; // "account:cas.naf" or "hashtag:ootd"
  kind: SourceKind;
  name: string;
  active: boolean;
  addedAt: number;
  lastFetchedAt: number | null;
  lastError: string | null;
  nextCursor: string | null; // Meta's bookmark for the next page ("load more"); null = no more
};

export const sourceId: (kind: SourceKind, name: string) => string = (kind: SourceKind, name: string): string =>
  `${kind}:${normalizeName(kind, name)}`;
