/** Suggests a reply in the persona's voice. Never sends anything. */
export interface ReplyWriter {
  suggest(input: { persona: string; platform: string; author: string | null; comment: string }): Promise<string>;
}
