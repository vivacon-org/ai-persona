export interface GeminiResponse {
  error?: { message?: string; details?: { retryDelay?: string }[] };
  candidates?: { content?: { parts?: { text?: string }[] }; finishReason?: string }[];
  promptFeedback?: { blockReason?: string };
}
