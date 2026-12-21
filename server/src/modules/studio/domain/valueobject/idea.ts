import type { Brief, PromptKind } from "./brief";
import type { PostDraft } from "./post-draft";

/** The prompt for one image of a picked post, with the post draft from the same AI call. */
export type Idea = {
  brief: Brief;
  kind?: PromptKind; // older ideas have none: image
  prompt: string;
  draft: PostDraft | null;
  at: number;
  /** The style preset (Persona tab) the prompt was written with, when one was chosen. */
  presetId?: string;
};
