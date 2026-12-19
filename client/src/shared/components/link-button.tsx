import type { ReactNode } from "react";
import { Button } from "./button";

export function LinkButton({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <Button variant="link" onClick={onClick}>
      {children}
    </Button>
  );
}
