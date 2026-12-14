import { type TranslationKey, I18N_KEYS, tr, translateExternalText } from "@/shared/i18n";

type PostCheckPattern = { pattern: RegExp; message: TranslationKey };

const checks: PostCheckPattern[] = [
  {
    pattern: /^(The image|Image \d+) is not a JPEG\. Auto-publishing requires JPEG for photos\.$/,
    message: I18N_KEYS.NOT_JPEG_AUTO_PUBLISHING,
  },
  {
    pattern: /^(The image|Image \d+) is over 8 MB \(Instagram's limit\)\.$/,
    message: I18N_KEYS.OVER_8_MB_INSTAGRAM,
  },
  {
    pattern:
      /^(The image|Image \d+) is (\d+×\d+)\. Instagram needs a shape between 4:5 \(tall\) and 1\.91:1 \(wide\)\.$/,
    message: I18N_KEYS.INSTAGRAM_NEEDS_SHAPE_BETWEEN,
  },
];

export function translatePostCheck(message: string): string {
  for (const check of checks) {
    const match: RegExpMatchArray | null = check.pattern.exec(message);
    if (!match?.[1]) continue;
    const imageNumber: string | undefined = /^Image (\d+)$/.exec(match[1])?.[1];
    const image: string = imageNumber ? tr(I18N_KEYS.IMAGE_VALUE1, { value1: imageNumber }) : tr(I18N_KEYS.THE_IMAGE);
    return tr(check.message, { value1: image, value2: match[2] });
  }
  const length: string | undefined = /^Caption with hashtags is over (\d+) characters\.$/.exec(message)?.[1];
  if (length) return tr(I18N_KEYS.CAPTION_HASHTAGS_OVER_CHARACTERS, { value1: length });
  const hashtags: string | undefined = /^(\d+) hashtags can look spammy; 5-10 focused ones are usually enough\.$/.exec(
    message,
  )?.[1];
  if (hashtags) return tr(I18N_KEYS.HASHTAGS_CAN_LOOK_SPAMMY, { value1: hashtags });
  return translateExternalText(message);
}
