import type { State, MediaSelection } from "@/shared/types";
import { useState, type ReactNode } from "react";
import { MediaPopupContext } from "./media-popup-context";
import { MediaPopup } from "./media-popup";

export function MediaPopupProvider({ children }: { children: ReactNode }) {
  const [selection, setSelection]: State<MediaSelection | null> = useState<MediaSelection | null>(null);
  return (
    <MediaPopupContext.Provider value={setSelection}>
      {children}
      {selection && <MediaPopup selection={selection} onClose={() => setSelection(null)} />}
    </MediaPopupContext.Provider>
  );
}
