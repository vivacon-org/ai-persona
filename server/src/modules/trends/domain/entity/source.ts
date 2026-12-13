export type SourceKind = "account" | "hashtag";

export interface Source {
  id: string; // "account:cas.naf" or "hashtag:ootd"
  kind: SourceKind;
  name: string;
  active: boolean;
  addedAt: number;
  lastFetchedAt: number | null;
  lastError: string | null;
  nextCursor: string | null; // Meta's bookmark for the next page ("load more"); null = no more
}

export const sourceId = (kind: SourceKind, name: string): string => `${kind}:${normalizeName(kind, name)}`;

export function normalizeName(kind: SourceKind, raw: string): string {
  let s = raw.trim();
  const url = s.match(/instagram\.com\/(?:explore\/tags\/)?([^/?#]+)/i);
  if (url?.[1]) s = url[1];
  s = s.replace(/^[@#]/, "").toLowerCase();
  return kind === "hashtag" ? s.replace(/[^\p{L}\p{N}_]/gu, "") : s.replace(/[^a-z0-9._]/g, "");
}
