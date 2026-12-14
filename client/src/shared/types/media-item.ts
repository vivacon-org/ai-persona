export type MediaType = "IMAGE" | "VIDEO" | "CAROUSEL_ALBUM";

export type MediaItem = {
  type: "IMAGE" | "VIDEO";
  url: string | null; // full image or video; Meta may leave it out for other accounts' reels
  thumbnailUrl: string | null;
};
