import { useState } from "react";

export function useBusy() {
  const [busy, setBusy]: [string | null, import("react").Dispatch<import("react").SetStateAction<string | null>>] =
    useState<string | null>(null);
  const run: (key: string, action: () => Promise<void>, onError: (message: string) => void) => Promise<void> = async (
    key: string,
    action: () => Promise<void>,
    onError: (message: string) => void,
  ) => {
    setBusy(key);
    try {
      await action();
    } catch (error) {
      onError((error as Error).message);
    } finally {
      setBusy(null);
    }
  };
  return [busy, run] as const;
}
