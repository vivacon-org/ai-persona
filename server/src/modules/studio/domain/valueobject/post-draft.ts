import { normalizeName } from "@/modules/shared/domain/valueobject/instagram-name";

/** Instagram limits for one post. */
export const LIMITS: { readonly images: 10; readonly caption: 2200; readonly hashtags: 30 } = {
  images: 10,
  caption: 2200,
  hashtags: 30,
} as const;

/** Caption, hashtags and alt text for the post, written by the same AI call as the brief. */
export type PostDraft = {
  caption: string;
  hashtags: string[];
  altText: string;
};

/** An AI draft cut to Instagram's limits, hashtags normalized and unique. */
export function cleanDraft(draft: PostDraft): PostDraft {
  const tags: string[] = draft.hashtags.map((tag) => normalizeName("hashtag", tag)).filter(Boolean);
  return {
    caption: draft.caption.slice(0, LIMITS.caption),
    hashtags: [...new Set(tags)].slice(0, LIMITS.hashtags),
    altText: draft.altText,
  };
}
