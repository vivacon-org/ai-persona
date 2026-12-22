import type { TextAiRequest } from "@/modules/shared/domain/valueobject/text-ai-request";

/** A language model that answers in JSON. Which service and which model answer is the provider's business. */
export interface TextAi {
  /** Models the persona can pick from; empty when they cannot be read. */
  listModels(): Promise<string[]>;
  json<T>(request: TextAiRequest): Promise<T>;
}
