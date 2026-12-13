import type { Brief, PromptKind } from "./brief";
import type { PostDraft } from "./post-draft";

/** The prompt for one image of a picked post, with the post draft from the same AI call. */
export interface Idea {
  brief: Brief;
  kind?: PromptKind; // older ideas have none: image
  prompt: string;
  draft: PostDraft | null;
  at: number;
}
