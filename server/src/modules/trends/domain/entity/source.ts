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

export function normalizeName(kind: SourceKind, raw: string): string {
  let normalized: string = raw.trim();
  const url: RegExpMatchArray | null = normalized.match(/instagram\.com\/(?:explore\/tags\/)?([^/?#]+)/i);
  if (url?.[1]) normalized = url[1];
  normalized = normalized.replace(/^[@#]/, "").toLowerCase();
  return kind === "hashtag" ? normalized.replace(/[^\p{L}\p{N}_]/gu, "") : normalized.replace(/[^a-z0-9._]/g, "");
}
