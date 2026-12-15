/** Cached list of available AI models. */
export interface ModelList {
  list(): Promise<string[]>;
}
