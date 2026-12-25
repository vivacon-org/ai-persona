/** Takes off the visible mark that some AI tools put on their pictures and clips. */
export interface WatermarkCleaner {
  /** name: the file name, which says the type. Null when there is no mark it knows. */
  clean(name: string, bytes: Uint8Array): Promise<{ bytes: Uint8Array; mime: string } | null>;
}
