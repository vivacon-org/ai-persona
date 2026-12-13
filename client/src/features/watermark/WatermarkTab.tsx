import "./watermark.css";
import { useId, useState } from "react";
import type { TabProps } from "@/shared/types/tab";
import type { WatermarkMode } from "./types";
import { WatermarkWorkspace } from "./WatermarkWorkspace";

const TABS = [
  { id: "general", label: "General" },
  { id: "custom", label: "Custom" },
] as const;

export function WatermarkTab(props: TabProps) {
  const id = useId();
  const [selectedMode, setSelectedMode] = useState<WatermarkMode>();
  const visibleTabs = props.status?.features?.watermarkGeneralTab ? TABS : TABS.slice(1);
  const mode = visibleTabs.find((tab) => tab.id === selectedMode)?.id ?? visibleTabs[0].id;
  const customAvailable = props.status?.features?.watermarkCustomAvailable === true;
  return (
    <section>
      <header className="bar"><h1>Watermark removal</h1></header>
      <div className="chips filters" role="tablist" aria-label="Watermark removal mode">
        {visibleTabs.map((tab) => (
          <button
            key={tab.id}
            id={`${id}-${tab.id}-tab`}
            aria-controls={`${id}-${tab.id}-panel`}
            type="button"
            role="tab"
            className={"chip action" + (mode === tab.id ? " on" : "")}
            aria-selected={mode === tab.id}
            tabIndex={mode === tab.id ? 0 : -1}
            onClick={() => setSelectedMode(tab.id)}
            onKeyDown={(event) => {
              if (visibleTabs.length < 2 || !["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
              event.preventDefault();
              const target = event.key === "Home" ? "general" : event.key === "End" ? "custom" : tab.id === "general" ? "custom" : "general";
              setSelectedMode(target);
              document.getElementById(`${id}-${target}-tab`)?.focus();
            }}
          >
            {tab.label}
          </button>
        ))}
      </div>
      {visibleTabs.map((tab) => (
        <div key={tab.id} id={`${id}-${tab.id}-panel`} role="tabpanel" aria-labelledby={`${id}-${tab.id}-tab`} hidden={mode !== tab.id}>
          {tab.id === "general" || customAvailable ? (
            <WatermarkWorkspace {...props} mode={tab.id} active={props.active && mode === tab.id} />
          ) : props.status && (
            <p className="panel">Custom video watermark removal is available on the local web server.</p>
          )}
        </div>
      ))}
    </section>
  );
}
