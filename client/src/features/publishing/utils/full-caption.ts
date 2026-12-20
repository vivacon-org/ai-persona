import type { Publication } from "@/features/publishing/types";

export const fullCaption: (publication: Pick<Publication, "caption" | "hashtags">) => string = (
  publication: Pick<Publication, "caption" | "hashtags">,
) => [publication.caption.trim(), publication.hashtags.map((tag) => "#" + tag).join(" ")].filter(Boolean).join("\n\n");
