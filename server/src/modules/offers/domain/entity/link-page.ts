/** The persona's public page with its offers. */
export type LinkPage = {
  /** Its address: /p/<handle>. Unique over all personas. */
  handle: string;
  title: string;
  bio: string;
  published: boolean;
};
