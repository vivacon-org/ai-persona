/** Where the last Meta usage reading is shared between copies of the app (Cloudflare runs several at once). */
export interface UsageStore {
  load(): Promise<{ usage: number; at: number } | null>;
  save(value: { usage: number; at: number }): Promise<void>;
}
