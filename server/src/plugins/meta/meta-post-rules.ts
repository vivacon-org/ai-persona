import { type ImageFacts, type Issue, type PostFacts, PublicationFormat } from "@/modules/publishing";
import { isVideoFile } from "@/modules/shared/domain/valueobject/media-item";

const AI_LABEL: RegExp = /\b(ai|aiart|aigenerated|aiinfluencer|aimodel|madewithai|virtualinfluencer)\b/;

/** What Meta's publishing API rejects, or what would hurt the account. The same for Instagram and Facebook. */
export function metaPostIssues({ format, caption, hashtags, media }: PostFacts): Issue[] {
  const out: Issue[] = [];
  const ratios: number[] = [];
  media.forEach((image: ImageFacts, index: number) => {
    if (isVideoFile(image.file)) return;
    const label: string = media.length > 1 ? `Image ${index + 1}` : "The image";
    if (!/\.jpe?g$/i.test(image.file))
      out.push({ level: "error", text: `${label} is not a JPEG. Auto-publishing requires JPEG for photos.` });
    if (image.bytes && image.bytes > 8 * 1024 * 1024)
      out.push({ level: "error", text: `${label} is over 8 MB (Instagram's limit).` });
    if (image.width && image.height) {
      const ratio: number = image.width / image.height;
      ratios.push(ratio);
      if (format !== PublicationFormat.STORY && (ratio < 0.8 - 0.01 || ratio > 1.91 + 0.01))
        out.push({
          level: "error",
          text: `${label} is ${image.width}×${image.height}. Instagram needs a shape between 4:5 (tall) and 1.91:1 (wide).`,
        });
    }
  });
  if (ratios.length > 1 && Math.max(...ratios) - Math.min(...ratios) > 0.02)
    out.push({
      level: "warn",
      text: "Carousel images have different shapes; Instagram crops them all to the first image's shape.",
    });
  const text: string = (caption + " " + hashtags.join(" ")).toLowerCase().replace(/#/g, " ");
  if (!AI_LABEL.test(text))
    out.push({
      level: "warn",
      text: "No AI disclosure. Meta asks to label realistic AI images: add e.g. #aigenerated, or turn on the AI label in the Instagram app.",
    });
  return out;
}
