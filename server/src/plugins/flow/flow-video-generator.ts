import type { GeneratedVideo, GenerateVideoInput, VideoGenerator } from "@/modules/character";
import type { FlowBridgeClient } from "./flow-bridge-client";
import type { BridgeMedia } from "./model/bridge-media";

const TIMEOUT_MS: number = 420_000;

/** Clips made in the user's Flow tab from a first picture. Length, model and size are the ones set in Flow. */
export class FlowVideoGenerator implements VideoGenerator {
  constructor(private client: FlowBridgeClient) {}

  async generate({ prompt, firstFrame }: GenerateVideoInput): Promise<GeneratedVideo> {
    const media: BridgeMedia = await this.client.make({
      kind: "video",
      prompt,
      pictures: [firstFrame],
      timeoutMs: TIMEOUT_MS,
    });
    return {
      bytes: media.bytes,
      mimeType: media.mimeType,
      width: media.width ?? 720,
      height: media.height ?? 1280,
    };
  }
}
