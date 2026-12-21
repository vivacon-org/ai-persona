import type { ReactNode, JSX } from "react";
import { Button } from "./button";

export function LinkButton({ onClick, children }: { onClick: () => void; children: ReactNode }): JSX.Element {
  return (
    <Button variant="link" onClick={onClick}>
      {children}
    </Button>
  );
}
