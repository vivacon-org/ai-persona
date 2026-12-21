/** Sizes offered for a generated image: "widthxheight" and what it is for. */
export const IMAGE_SIZES: readonly { value: string; label: string }[] = [
  { value: "1080x1350", label: "1080×1350 (Instagram 4:5)" },
  { value: "1024x1024", label: "1024×1024 (1:1)" },
  { value: "1080x1920", label: "1080×1920 (9:16 Story)" },
  { value: "2048x2048", label: "2048×2048 (2K)" },
];

export function parseImageSize(value: string): { width: number; height: number } {
  const [width = 0, height = 0]: number[] = value.split("x").map(Number);
  return { width: width || 1080, height: height || 1350 };
}
