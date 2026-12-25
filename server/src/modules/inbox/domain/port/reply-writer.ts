/** Suggests a reply in the persona's voice. Never sends anything. */
export interface ReplyWriter {
  suggest(input: {
    persona: string;
    platform: string;
    author: string | null;
    comment: string;
    /** What the persona's public page offers, for comments that ask for it; may be empty. */
    offers: string;
  }): Promise<string>;
}
