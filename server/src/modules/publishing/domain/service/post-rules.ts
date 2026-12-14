import { isVideoFile } from "../../../shared/domain/valueobject/media-item";
import { normalizeName } from "../../../trends";
import { PublicationFormat } from "../valueobject/publication-format";
import type { PlatformResult } from "../valueobject/platform-result";
import type { Publication } from "../entity/publication";
import type { PostDraft } from "../../../studio";
import { publicationFormatOf } from "./publication-format-resolver";

/** Instagram limits for one post. */
export const LIMITS: { readonly images: 10; readonly caption: 2200; readonly hashtags: 30 } = {
  images: 10,
  caption: 2200,
  hashtags: 30,
} as const;

export type Issue = { level: "error" | "warn"; text: string };

/** Caption and hashtags as they are posted. */
export function fullCaptionOf(publication: Pick<Publication, "caption" | "hashtags">) {
  return [publication.caption.trim(), publication.hashtags.map((tag) => "#" + tag).join(" ")]
    .filter(Boolean)
    .join("\n\n");
}

/** An AI draft cut to Instagram's limits, hashtags normalized and unique. */
export function cleanDraft(draft: PostDraft): PostDraft {
  const tags: string[] = draft.hashtags.map((tag) => normalizeName("hashtag", tag)).filter(Boolean);
  return {
    caption: draft.caption.slice(0, LIMITS.caption),
    hashtags: [...new Set(tags)].slice(0, LIMITS.hashtags),
    altText: draft.altText,
  };
}

/** Keeps earlier results of platforms that worked; replaces the others. */
export function mergeResults(old: PlatformResult[], add: PlatformResult[]): PlatformResult[] {
  return [...old.filter((result) => result.ok && !add.some((added) => added.platform === result.platform)), ...add];
}

/** What a post check needs to know about each image. */
export type ImageFacts = {
  file: string;
  width?: number | null;
  height?: number | null;
  bytes?: number | null;
};

/**
 * Checks before posting (pure: no I/O). "error" blocks auto-publishing (Instagram would reject it or it would hurt
 * the account); "warn" is advice. Manual posting is never blocked.
 */
export function checkPost(publication: Publication, images: (ImageFacts | null)[], postedBefore: Set<string>): Issue[] {
  const out: Issue[] = [];
  const format: PublicationFormat = publicationFormatOf(
    publication,
    images.map((media) => media?.file),
  );
  const count: number = images.length;
  const videoCount: number = images.filter((media) => media && isVideoFile(media.file)).length;
  if (!count || images.some((media) => !media)) out.push({ level: "error", text: "Choose media that still exists." });
  if (format === PublicationFormat.CAROUSEL) {
    if (count < 2 || count > LIMITS.images) out.push({ level: "error", text: "Choose 2 to 10 items for a carousel." });
    if (videoCount && publication.platforms.includes("facebook"))
      out.push({
        level: "error",
        text: "Facebook Page multi-photo posts accept photos only. Use Instagram for a carousel with video.",
      });
  } else if (count !== 1) {
    out.push({ level: "error", text: "This format needs exactly one media item." });
  }
  if (format === PublicationFormat.REEL && videoCount !== 1)
    out.push({ level: "error", text: "A Reel needs one video." });
  if (format === PublicationFormat.PHOTO && videoCount)
    out.push({ level: "error", text: "A photo post needs one image." });
  if (format === PublicationFormat.STORY && publication.caption.trim())
    out.push({
      level: "warn",
      text: "Story publishing uses the media only. Put any text into the image or video itself.",
    });
  const ratios: number[] = [];
  images.forEach((image, index) => {
    if (!image) return;
    if (isVideoFile(image.file)) return;
    const label: string = publication.resultIds.length > 1 ? `Image ${index + 1}` : "The image";
    if (!/\.jpe?g$/i.test(image.file))
      out.push({ level: "error", text: `${label} is not a JPEG. Auto-publishing requires JPEG for photos.` });
    if (image.bytes && image.bytes > 8 * 1024 * 1024)
      out.push({ level: "error", text: `${label} is over 8 MB (Instagram's limit).` });
    if (image.width && image.height) {
      const ratio: number = image.width / image.height;
      ratios.push(ratio);
      if (format !== PublicationFormat.STORY && (ratio < 0.8 - 0.01 || ratio > 1.91 + 0.01)) {
        out.push({
          level: "error",
          text: `${label} is ${image.width}×${image.height}. Instagram needs a shape between 4:5 (tall) and 1.91:1 (wide).`,
        });
      }
    }
  });
  if (ratios.length > 1 && Math.max(...ratios) - Math.min(...ratios) > 0.02) {
    out.push({
      level: "warn",
      text: "Carousel images have different shapes; Instagram crops them all to the first image's shape.",
    });
  }
  if (publication.resultIds.some((resultId) => postedBefore.has(resultId)))
    out.push({ level: "error", text: "An image was already posted before." });
  if (!publication.caption.trim()) out.push({ level: "warn", text: "The caption is empty." });
  if (fullCaptionOf(publication).length > LIMITS.caption)
    out.push({ level: "error", text: `Caption with hashtags is over ${LIMITS.caption} characters.` });
  if (publication.hashtags.length > 15)
    out.push({
      level: "warn",
      text: `${publication.hashtags.length} hashtags can look spammy; 5-10 focused ones are usually enough.`,
    });
  if (!publication.platforms.length) out.push({ level: "error", text: "Choose Instagram, Facebook or both." });
  const text: string = (publication.caption + " " + publication.hashtags.join(" ")).toLowerCase();
  if (!/\b(ai|aiart|aigenerated|aiinfluencer|aimodel|madewithai|virtualinfluencer)\b/.test(text.replace(/#/g, " "))) {
    out.push({
      level: "warn",
      text: "No AI disclosure. Meta asks to label realistic AI images: add e.g. #aigenerated, or turn on the AI label in the Instagram app.",
    });
  }
  return out;
}
