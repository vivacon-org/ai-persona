import type { SchemaNode } from "./schema-node";

/** Gemini API client contract. */
export interface GeminiApi {
  readonly configured: boolean;
  listModels(): Promise<string[]>;
  check(): Promise<string>;
  json<T>(
    models: string[],
    system: string,
    text: string,
    images: Uint8Array[],
    schema: SchemaNode,
    temperature: number,
  ): Promise<T>;
}
