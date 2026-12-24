import type { SchemaNode } from "@/modules/shared/domain/valueobject/schema-node";

/** Gemini API client contract. */
export interface GeminiClient {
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
    video?: Uint8Array,
  ): Promise<T>;
}
