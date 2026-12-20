import type { Brief, PromptKind } from "@/modules/studio/domain/valueobject/brief";
import type { PostDraft } from "@/modules/studio/domain/valueobject/post-draft";

export interface AiWriter {
  /** One call: the Flow brief and the post draft. kind "video": image(s) are Reel frames or cover, and the brief is for a short video. */
  brief(
    image: Uint8Array | Uint8Array[] | null,
    note: string,
    persona: string,
    kind?: PromptKind,
  ): Promise<{ brief: Brief; draft: PostDraft }>;
  /** Only when you ask for a new caption. */
  caption(brief: Brief | null, note: string, persona: string): Promise<PostDraft>;
}
