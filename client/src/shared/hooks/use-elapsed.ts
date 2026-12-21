import { useEffect, useState, type Dispatch, type SetStateAction } from "react";

export function useElapsed(): number {
  const [start]: [number, Dispatch<SetStateAction<number>>] = useState(Date.now());
  const [, tick]: [number, Dispatch<SetStateAction<number>>] = useState(0);
  useEffect(() => {
    const intervalId: number = window.setInterval(() => tick((count) => count + 1), 250);
    return () => clearInterval(intervalId);
  }, []);
  return (Date.now() - start) / 1000;
}
