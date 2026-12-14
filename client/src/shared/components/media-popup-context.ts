import { createContext } from "react";
import type { MediaSelection } from "@/shared/types";

export const MediaPopupContext: import("react").Context<(selection: MediaSelection) => void> = createContext<
  (selection: MediaSelection) => void
>(() => {});
