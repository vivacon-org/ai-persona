import { createContext, type Context } from "react";
import type { MediaSelection } from "@/shared/types";

export const MediaPopupContext: Context<(selection: MediaSelection) => void> = createContext<
  (selection: MediaSelection) => void
>(() => {});
