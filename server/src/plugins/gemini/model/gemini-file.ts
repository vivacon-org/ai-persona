/** A file in the Gemini Files API (kept by Google for 48 hours at most). */
export type GeminiFile = {
  name?: string;
  uri?: string;
  mimeType?: string;
  state?: "PROCESSING" | "ACTIVE" | "FAILED";
  videoMetadata?: { videoDuration?: string };
};
