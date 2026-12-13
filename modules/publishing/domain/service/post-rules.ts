import { isVideoFile } from "../../../shared/domain/valueobject/media-item";
import { normalizeName } from "../../../trends";
import { PublicationFormat } from "../valueobject/publication-format";
import type { PlatformResult } from "../valueobject/platform-result";
import type { Publication } from "../entity/publication";
import type { PostDraft } from "../../../studio";
import { publicationFormatOf } from "./publication-format-resolver";

/** Instagram limits for one post. */
export const LIMITS = { images: 10, caption: 2200, hashtags: 30 } as const;

export type Issue = { level: "error" | "warn"; text: string };

/** Caption and hashtags as they are posted. */
export function fullCaptionOf(p: Pick<Publication, "caption" | "hashtags">) {
  return [p.caption.trim(), p.hashtags.map((h) => "#" + h).join(" ")].filter(Boolean).join("\n\n");
}

/** An AI draft cut to Instagram's limits, hashtags normalized and unique. */
export function cleanDraft(d: PostDraft): PostDraft {
  const tags = d.hashtags.map((h) => normalizeName("hashtag", h)).filter(Boolean);
  return { caption: d.caption.slice(0, LIMITS.caption), hashtags: [...new Set(tags)].slice(0, LIMITS.hashtags), altText: d.altText };
}

/** Keeps earlier results of platforms that worked; replaces the others. */
export function mergeResults(old: PlatformResult[], add: PlatformResult[]): PlatformResult[] {
  return [...old.filter((r) => r.ok && !add.some((a) => a.platform === r.platform)), ...add];
}

/** What a post check needs to know about each image. */
export interface ImageFacts {
  file: string;
  width?: number | null;
  height?: number | null;
  bytes?: number | null;
}

/**
 * Checks before posting (pure: no I/O). "error" blocks auto-publishing (Instagram would reject it or it would hurt
 * the account); "warn" is advice. Manual posting is never blocked.
 */
export function checkPost(p: Publication, images: (ImageFacts | null)[], postedBefore: Set<string>): Issue[] {
  const out: Issue[] = [];
  const format = publicationFormatOf(p, images.map((media) => media?.file));
  const count = images.length;
  const videoCount = images.filter((media) => media && isVideoFile(media.file)).length;
  if (!count || images.some((media) => !media)) out.push({ level: "error", text: "Choose media that still exists." });
  if (format === PublicationFormat.CAROUSEL) {
    if (count < 2 || count > LIMITS.images) out.push({ level: "error", text: "Choose 2 to 10 items for a carousel." });
    if (videoCount && p.platforms.includes("facebook")) out.push({ level: "error", text: "Facebook Page multi-photo posts accept photos only. Use Instagram for a carousel with video." });
  } else if (count !== 1) {
    out.push({ level: "error", text: "This format needs exactly one media item." });
  }
  if (format === PublicationFormat.REEL && videoCount !== 1) out.push({ level: "error", text: "A Reel needs one video." });
  if (format === PublicationFormat.PHOTO && videoCount) out.push({ level: "error", text: "A photo post needs one image." });
  if (format === PublicationFormat.STORY && p.caption.trim()) out.push({ level: "warn", text: "Story publishing uses the media only. Put any text into the image or video itself." });
  const ratios: number[] = [];
  images.forEach((r, i) => {
    if (!r) return;
    if (isVideoFile(r.file)) return;
    const n = p.resultIds.length > 1 ? `Image ${i + 1}` : "The image";
    if (!/\.jpe?g$/i.test(r.file)) out.push({ level: "error", text: `${n} is not a JPEG. Auto-publishing requires JPEG for photos.` });
    if (r.bytes && r.bytes > 8 * 1024 * 1024) out.push({ level: "error", text: `${n} is over 8 MB (Instagram's limit).` });
    if (r.width && r.height) {
      const ratio = r.width / r.height;
      ratios.push(ratio);
      if (format !== PublicationFormat.STORY && (ratio < 0.8 - 0.01 || ratio > 1.91 + 0.01)) {
        out.push({ level: "error", text: `${n} is ${r.width}×${r.height}. Instagram needs a shape between 4:5 (tall) and 1.91:1 (wide).` });
      }
    }
  });
  if (ratios.length > 1 && Math.max(...ratios) - Math.min(...ratios) > 0.02) {
    out.push({ level: "warn", text: "Carousel images have different shapes; Instagram crops them all to the first image's shape." });
  }
  if (p.resultIds.some((r) => postedBefore.has(r))) out.push({ level: "error", text: "An image was already posted before." });
  if (!p.caption.trim()) out.push({ level: "warn", text: "The caption is empty." });
  if (fullCaptionOf(p).length > LIMITS.caption) out.push({ level: "error", text: `Caption with hashtags is over ${LIMITS.caption} characters.` });
  if (p.hashtags.length > 15) out.push({ level: "warn", text: `${p.hashtags.length} hashtags can look spammy; 5-10 focused ones are usually enough.` });
  if (!p.platforms.length) out.push({ level: "error", text: "Choose Instagram, Facebook or both." });
  const text = (p.caption + " " + p.hashtags.join(" ")).toLowerCase();
  if (!/\b(ai|aiart|aigenerated|aiinfluencer|aimodel|madewithai|virtualinfluencer)\b/.test(text.replace(/#/g, " "))) {
    out.push({ level: "warn", text: "No AI disclosure. Meta asks to label realistic AI images: add e.g. #aigenerated, or turn on the AI label in the Instagram app." });
  }
  return out;
}
