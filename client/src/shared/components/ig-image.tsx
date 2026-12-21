import classes from "@/shared/styles/classes";
import { joinClasses } from "@/shared/styles/join-classes";
import { I18N_KEYS, tr } from "@/shared/i18n";
import type { State, MediaItem } from "@/shared/types";
import { useEffect, useState, type JSX } from "react";
import { imageUrlOf } from "@/shared/utils";

export function IgImage({
  item,
  className,
  title,
  onClick,
}: {
  item: MediaItem | undefined;
  className?: string;
  title?: string;
  onClick?: () => void;
}): JSX.Element {
  const [broken, setBroken]: State<boolean> = useState(false);
  const url: string | null = imageUrlOf(item);
  useEffect(() => setBroken(false), [url]);
  if (!url || broken) {
    return (
      <div className={joinClasses(className ?? "", classes.expired)} title={title} onClick={onClick}>
        {tr(I18N_KEYS.LINK_EXPIRED)}
      </div>
    );
  }
  return (
    <img
      className={className}
      src={url}
      title={title}
      alt={title ?? tr(I18N_KEYS.INSTAGRAM_IMAGE)}
      onClick={onClick}
      referrerPolicy="no-referrer"
      onError={() => setBroken(true)}
    />
  );
}
