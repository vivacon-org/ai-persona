export const MAX_PATCH_SIDE = 512;

/** Fill the rectangle interior from the four surrounding edges. The one-pixel border is preserved. */
export function repairImagePatch(pixels: Uint8Array, width: number, height: number): void {
  const stride = width * 4;
  for (let y = 1; y < height - 1; y++) {
    const topWeight = 1 - y / (height - 1);
    const bottomWeight = 1 - topWeight;
    const row = y * stride;
    for (let x = 1; x < width - 1; x++) {
      const leftWeight = 1 - x / (width - 1);
      const rightWeight = 1 - leftWeight;
      const column = x * 4;
      for (let channel = 0; channel < 4; channel++) {
        const horizontal = (pixels[row + channel] ?? 0) * leftWeight + (pixels[row + stride - 4 + channel] ?? 0) * rightWeight;
        const vertical = (pixels[column + channel] ?? 0) * topWeight + (pixels[(height - 1) * stride + column + channel] ?? 0) * bottomWeight;
        pixels[row + column + channel] = Math.round((horizontal + vertical) / 2);
      }
    }
  }
}
