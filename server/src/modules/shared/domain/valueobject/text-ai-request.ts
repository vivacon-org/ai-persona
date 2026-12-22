import type { SchemaNode } from "./schema-node";

export type TextAiRequest = {
  system: string;
  text: string;
  /** Pictures the model should look at (JPEG, PNG or WebP bytes). */
  images: Uint8Array[];
  /** The shape of the JSON answer. */
  schema: SchemaNode;
  temperature: number;
};
