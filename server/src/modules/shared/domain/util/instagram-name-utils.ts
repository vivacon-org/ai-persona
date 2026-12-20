export type NameKind = "account" | "hashtag";

export function normalizeName(kind: NameKind, raw: string): string {
  let normalized: string = raw.trim();
  const url: RegExpMatchArray | null = normalized.match(/instagram\.com\/(?:explore\/tags\/)?([^/?#]+)/i);
  if (url?.[1]) normalized = url[1];
  normalized = normalized.replace(/^[@#]/, "").toLowerCase();
  return kind === "hashtag" ? normalized.replace(/[^\p{L}\p{N}_]/gu, "") : normalized.replace(/[^a-z0-9._]/g, "");
}

export function hashtagsIn(text: string): string[] {
  return [...text.matchAll(/#([\p{L}\p{N}_]+)/gu)].map((match) => (match[1] ?? "").toLowerCase()).filter(Boolean);
}
