import { imageSizeOf, type ImageSize } from "@/modules/shared/domain/util/image-size";

/** What Instagram takes in the feed: from 4:5 (tall) to 1.91:1 (wide). */
const TALLEST: number = 4 / 5;
const WIDEST: number = 1.91;
const WIDTH: number = 1080;

/** The size for a remake of this picture: its own shape, as far as Instagram takes it. Null: the file does not say. */
export function remakeSize(bytes: Uint8Array): ImageSize | null {
  const size: ImageSize | null = imageSizeOf(bytes);
  if (!size?.width || !size.height) return null;
  const ratio: number = Math.min(WIDEST, Math.max(TALLEST, size.width / size.height));
  return { width: WIDTH, height: Math.round(WIDTH / ratio) };
}

/** The shape in words, such as "vertical 4:5". */
export function shapeWords({ width, height }: ImageSize = { width: 4, height: 5 }): string {
  const ratio: number = width / height;
  if (ratio < 0.95) return `vertical ${ratio < 0.83 ? "4:5" : `${ratio.toFixed(2)}:1`}`;
  return ratio <= 1.05 ? "square 1:1" : `horizontal ${ratio.toFixed(2)}:1`;
}
