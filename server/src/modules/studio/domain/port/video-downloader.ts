/**
 * Gets the video behind the public link of a short post. A plugin implements it for its own network and offers it as
 * `adapters.videoDownloader`; the core asks whichever one handles the link, so another network needs no change here.
 */
export interface VideoDownloader {
  /** Whether this kind of link is one it downloads. No I/O. */
  handles(link: string): boolean;
  /** A temporary address of the video file, for a player. Throws when the video is not public. */
  locate(link: string): Promise<string>;
  /** The video, in memory only. Throws when it cannot be downloaded. */
  download(link: string, maxBytes: number): Promise<Uint8Array>;
}
