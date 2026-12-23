import classes from "@/features/settings/styles/classes";
import type { JSX } from "react";
import type { StoredFile } from "@/features/settings/types";
import { Badge, MediaThumbnail, type BadgeTone } from "@/shared/components";
import { I18N_KEYS, locale, tr, type TranslationKey } from "@/shared/i18n";
import { joinClasses } from "@/shared/styles/join-classes";
import type { PreviewMedia } from "@/shared/types";
import { formatBytes } from "@/shared/utils";

/** What to know before deleting a file; null for one that is only lying in Studio or the gallery. */
function useOf({ post, reference, discarded, source }: StoredFile): { label: TranslationKey; tone: BadgeTone } | null {
  if (post === "waiting") return { label: I18N_KEYS.IN_UNPUBLISHED_POST, tone: "scheduled" };
  if (post === "published") return { label: I18N_KEYS.PUBLISHED, tone: "published" };
  if (reference) return { label: I18N_KEYS.REFERENCE, tone: "published" };
  if (discarded) return { label: I18N_KEYS.DISCARDED_FILE, tone: "draft" };
  return source === "temporary" ? { label: I18N_KEYS.TEMPORARY_FILE, tone: "draft" } : null;
}

/** One stored picture or video with its size, and the box that chooses it for deleting. */
export function StorageTile({
  item,
  previews,
  index,
  chosen,
  onToggle,
}: {
  item: StoredFile;
  previews: PreviewMedia[];
  index: number;
  chosen: boolean;
  onToggle: () => void;
}): JSX.Element {
  const use: { label: TranslationKey; tone: BadgeTone } | null = useOf(item);
  const waiting: boolean = item.post === "waiting";
  const size: string = formatBytes(item.bytes);
  return (
    <li className={joinClasses(classes.storageTile, chosen && classes.chosen)}>
      <MediaThumbnail items={previews} index={index} />
      <label title={waiting ? tr(I18N_KEYS.UNPUBLISHED_POST_NEEDS_FILE) : undefined}>
        <input type="checkbox" checked={chosen} disabled={waiting} onChange={onToggle} />
        <span>
          <b>{size}</b>
          <span className={joinClasses(classes.small, classes.muted)}>
            {new Date(item.createdAt).toLocaleDateString(locale())}
          </span>
        </span>
      </label>
      {use && (
        <Badge tone={use.tone} status>
          {tr(use.label)}
        </Badge>
      )}
    </li>
  );
}
