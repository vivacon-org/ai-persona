import type { Brief } from "@/modules/studio/domain/valueobject/brief";
import type { BriefReference } from "@/modules/studio/domain/valueobject/brief-reference";
import type { TextMode } from "@/modules/studio/domain/valueobject/text-mode";
import type { PostDraft } from "@/modules/studio/domain/valueobject/post-draft";

export interface AiWriter {
  /** One call: the Flow brief and the post draft. A "video" or "cover" reference gives the brief of a short video. */
  brief(
    reference: BriefReference,
    note: string,
    persona: string,
    textMode?: TextMode,
  ): Promise<{ brief: Brief; draft: PostDraft }>;
  /** Only when you ask for a new caption. */
  caption(brief: Brief | null, note: string, persona: string): Promise<PostDraft>;
}
