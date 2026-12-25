/** What the quality check says about a picture or clip. */
export type QualityReport = {
  /** 0 to 100. */
  score: number;
  /** Short and concrete, so that the next try can fix them. Empty when there is nothing to say. */
  problems: string[];
};
