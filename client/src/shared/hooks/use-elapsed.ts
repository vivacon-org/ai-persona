import { useEffect, useState } from "react";

export function useElapsed() {
  const [start]: [number, import("react").Dispatch<import("react").SetStateAction<number>>] = useState(Date.now());
  const [, tick]: [number, import("react").Dispatch<import("react").SetStateAction<number>>] = useState(0);
  useEffect(() => {
    const intervalId: number = window.setInterval(() => tick((count) => count + 1), 250);
    return () => clearInterval(intervalId);
  }, []);
  return (Date.now() - start) / 1000;
}
