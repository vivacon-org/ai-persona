import { I18N_KEYS, tr } from "@/shared/i18n";
import { Button } from "./button";

export function CloseButton({
  onClick,
  label = tr(I18N_KEYS.CLOSE),
  disabled,
}: {
  onClick: () => void;
  label?: string;
  disabled?: boolean | undefined;
}) {
  return (
    <Button variant="close" onClick={onClick} aria-label={label} disabled={disabled}>
      ✕
    </Button>
  );
}
