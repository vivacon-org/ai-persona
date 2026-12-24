/**
 * What the AI looks at to write a brief: the photo of a post, a whole Reel with its sound,
 * or only the cover of a Reel when its video is not shared.
 */
export type BriefReference = { type: "image" | "cover"; bytes: Uint8Array } | { type: "video"; video: Uint8Array };
