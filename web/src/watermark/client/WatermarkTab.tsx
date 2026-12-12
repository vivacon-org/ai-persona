import { useId, useState } from "react";
import type { TabProps } from "../../client/App";
import type { WatermarkMode } from "../types";
import { WatermarkWorkspace } from "./WatermarkWorkspace";

const TABS = [
  { id: "general", label: "General" },
  { id: "custom", label: "Custom" },
] as const;

export function WatermarkTab(props: TabProps) {
  const id = useId();
  const [mode, setMode] = useState<WatermarkMode>("general");
  return (
    <section>
      <header className="bar"><h1>Watermark removal</h1></header>
      <div className="chips filters" role="tablist" aria-label="Watermark removal mode">
        {TABS.map((tab) => (
          <button
            key={tab.id}
            id={`${id}-${tab.id}-tab`}
            aria-controls={`${id}-${tab.id}-panel`}
            type="button"
            role="tab"
            className={"chip action" + (mode === tab.id ? " on" : "")}
            aria-selected={mode === tab.id}
            tabIndex={mode === tab.id ? 0 : -1}
            onClick={() => setMode(tab.id)}
            onKeyDown={(event) => {
              if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
              event.preventDefault();
              const target = event.key === "Home" ? "general" : event.key === "End" ? "custom" : tab.id === "general" ? "custom" : "general";
              setMode(target);
              document.getElementById(`${id}-${target}-tab`)?.focus();
            }}
          >
            {tab.label}
          </button>
        ))}
      </div>
      {TABS.map((tab) => (
        <div key={tab.id} id={`${id}-${tab.id}-panel`} role="tabpanel" aria-labelledby={`${id}-${tab.id}-tab`} hidden={mode !== tab.id}>
          <WatermarkWorkspace {...props} mode={tab.id} active={props.active && mode === tab.id} />
        </div>
      ))}
    </section>
  );
}
