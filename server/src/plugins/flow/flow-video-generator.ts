import type { BrowserJobs, BrowserMedia } from "@/modules/browser";
import type { GeneratedVideo, GenerateVideoInput, VideoGenerator } from "@/modules/character";
import { FLOW } from "./flow-service";

const TIMEOUT_MS: number = 420_000;

/** Clips made in the user's Flow tab from a first picture. Length, model and size are the ones set in Flow. */
export class FlowVideoGenerator implements VideoGenerator {
  constructor(private browserJobs: BrowserJobs) {}

  async generate({ prompt, firstFrame }: GenerateVideoInput): Promise<GeneratedVideo> {
    const media: BrowserMedia = await this.browserJobs.make({
      service: FLOW,
      kind: "video",
      prompt,
      pictures: [firstFrame],
      timeoutMs: TIMEOUT_MS,
      tall: false,
    });
    return {
      bytes: media.bytes,
      mimeType: media.mimeType,
      width: media.width ?? 720,
      height: media.height ?? 1280,
    };
  }
}
