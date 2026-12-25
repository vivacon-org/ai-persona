/** One answer of Google's Interactions API, only the fields read here. */
export type GeminiInteraction = {
  id?: string;
  status?: string;
  error?: { message?: string };
  steps?: {
    type?: string;
    content?: { type?: string; text?: string; data?: string; mime_type?: string; uri?: string }[];
  }[];
};
