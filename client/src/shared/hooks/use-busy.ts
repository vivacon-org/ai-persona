import { useState } from "react";
import { errorMessage } from "@/shared/utils";

export function useBusy(): readonly [
  string | null,
  (key: string, action: () => Promise<void>, onError: (message: string) => void) => Promise<void>,
] {
  const [busy, setBusy] = useState<string | null>(null);
  const run = async (key: string, action: () => Promise<void>, onError: (message: string) => void) => {
    setBusy(key);
    try {
      await action();
    } catch (error) {
      onError(errorMessage(error));
    } finally {
      setBusy(null);
    }
  };
  return [busy, run] as const;
}
