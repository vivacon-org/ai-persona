import type { Brief } from "@/modules/studio/domain/valueobject/brief";
import type { BriefGoal } from "@/modules/studio/domain/valueobject/brief-goal";
import type { BriefReference } from "@/modules/studio/domain/valueobject/brief-reference";
import type { CaptionMedia } from "@/modules/studio/domain/valueobject/caption-media";
import type { PostDraft } from "@/modules/studio/domain/valueobject/post-draft";

export interface AiWriter {
  /**
   * One call: the Flow brief and the post draft. A "video" or "cover" reference gives the brief of a short video. A whole
   * video is always remade.
   */
  brief(
    reference: BriefReference,
    note: string,
    persona: string,
    goal: BriefGoal,
  ): Promise<{ brief: Brief; draft: PostDraft }>;
  /** Only when you ask for a new caption. */
  caption(brief: Brief | null, note: string, persona: string, media?: CaptionMedia): Promise<PostDraft>;
}
