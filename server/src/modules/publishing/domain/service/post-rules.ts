import { isVideoFile } from "@/modules/shared/domain/valueobject/media-item";
import { PublicationFormat } from "@/modules/publishing/domain/valueobject/publication-format";
import type { PlatformResult } from "@/modules/publishing/domain/valueobject/platform-result";
import type { Publication } from "@/modules/publishing/domain/entity/publication";
import { cleanDraft, LIMITS } from "@/modules/studio";
import type { Publisher } from "@/modules/publishing/domain/port/publisher";
import type { ImageFacts } from "@/modules/publishing/domain/valueobject/image-facts";
import type { Issue } from "@/modules/publishing/domain/valueobject/issue";
import { publicationFormatOf } from "./publication-format-resolver";

export { LIMITS, cleanDraft };

/** Caption and hashtags as they are posted. */
export function fullCaptionOf(publication: Pick<Publication, "caption" | "hashtags">): string {
  return [publication.caption.trim(), publication.hashtags.map((tag) => "#" + tag).join(" ")]
    .filter(Boolean)
    .join("\n\n");
}

/** Keeps earlier results of platforms that worked; replaces the others. */
export function mergeResults(old: PlatformResult[], add: PlatformResult[]): PlatformResult[] {
  return [...old.filter((result) => result.ok && !add.some((added) => added.platform === result.platform)), ...add];
}

/**
 * Checks before posting (pure: no I/O): the app's own rules, then the rules of each chosen network, which only its
 * publisher knows. "error" blocks auto-publishing; "warn" is advice. Manual posting is never blocked.
 */
export function checkPost(
  publication: Publication,
  images: (ImageFacts | null)[],
  postedBefore: Set<string>,
  publishers: readonly Pick<Publisher, "platform" | "check">[],
): Issue[] {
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
  const media: ImageFacts[] = images.filter((image): image is ImageFacts => image !== null);
  const { caption, hashtags }: Publication = publication;
  // Two networks may share a rule: said once.
  for (const publisher of publishers.filter(({ platform }) => publication.platforms.includes(platform)))
    for (const issue of publisher.check({ format, caption, hashtags, media }))
      if (!out.some(({ text }) => text === issue.text)) out.push(issue);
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
  if (!publication.platforms.length) out.push({ level: "error", text: "Choose at least one network." });
  return out;
}
