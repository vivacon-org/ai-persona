/** A Facebook Page the user manages, with its Page token and the Instagram business account linked to it, if any. */
export type MetaPage = {
  id: string;
  name: string;
  token: string;
  instagram: { id: string; username: string } | null;
};
