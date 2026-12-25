import type { ImageFacts } from "./image-facts";
import type { PublicationFormat } from "./publication-format";

/** What a network needs to know to check a post against its own rules. */
export type PostFacts = {
  format: PublicationFormat;
  caption: string;
  hashtags: string[];
  aiLabel: boolean;
  paidPartnership: boolean;
  /** The media that still exists, in order. */
  media: ImageFacts[];
};
