import type { JobKind, JobRequest } from "../protocol.ts";

/** How to find a control again. Flow's class names change with each release, so only what a person sees is kept. */
export type Locator = {
  tag: string;
  role: string;
  label: string;
  nth: number;
  /** A button that opens a menu often shows the chosen value ("4:5"), so its label changes. Then its place counts. */
  menu?: { kind: string; nth: number };
};

export type Step =
  | { type: "click"; target: Locator }
  | { type: "prompt"; target: Locator }
  | { type: "files"; target: Locator; how: "input" | "drop" | "paste" };

/** What the user did once by hand. The last step is the click that starts the work in Flow. */
export type Recipe = { steps: Step[]; recordedAt: number };

export const RECIPE_SLOTS = ["image", "image+files", "tall", "tall+files", "video", "video+files"] as const;
export type RecipeSlot = (typeof RECIPE_SLOTS)[number];

export const SLOT_NAMES: Record<RecipeSlot, string> = {
  image: "Picture from a text",
  "image+files": "Picture from a text and pictures",
  tall: "Tall picture (9:16) from a text",
  "tall+files": "Tall picture (9:16) from a text and pictures",
  video: "Video from a text",
  "video+files": "Video from a text and a picture",
};

export function slotFor({ kind, files, tall }: Pick<JobRequest, "kind" | "files" | "tall">): RecipeSlot {
  const shape = kind === "image" && tall ? "tall" : kind;
  return files.length ? `${shape}+files` : shape;
}

export function kindOfSlot(slot: RecipeSlot): JobKind {
  return slot.startsWith("video") ? "video" : "image";
}

/** Says when a result has a shape that cannot be posted, or null when it is fine. */
export function shapeProblem(slot: RecipeSlot, { width, height }: { width: number; height: number }): string | null {
  const ratio = width / height;
  if (slot.startsWith("image"))
    return ratio < 0.79 || ratio > 1.92 ? "Instagram takes pictures between 4:5 and 1.91:1 only." : null;
  return ratio > 0.6 ? "It is not 9:16." : null;
}

/** Says what is missing in a recording, or null when it can be used. */
export function recipeProblem(steps: readonly Step[], slot: RecipeSlot): string | null {
  if (!steps.some((step) => step.type === "prompt")) return "No text was typed into the prompt box.";
  if (slot.endsWith("+files") && !steps.some((step) => step.type === "files")) return "No picture was added.";
  if (!slot.endsWith("+files") && steps.some((step) => step.type === "files"))
    return "A picture was added. Choose the kind with pictures for this.";
  if (steps.at(-1)?.type !== "click") return "The last step must be the click that starts the work.";
  return null;
}
