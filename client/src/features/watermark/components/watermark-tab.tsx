import { I18N_KEYS, tr } from "@/shared/i18n";
import type { State, TabProps } from "@/shared/types";
import "@/features/watermark/styles/watermark.scss";
import { useId, useState } from "react";
import type { WatermarkMode } from "../types";
import { WatermarkWorkspace } from "./watermark-workspace";

type ModeTab = { readonly id: WatermarkMode; readonly label: I18N_KEYS.TranslationKey };
const TABS: readonly [ModeTab, ModeTab] = [
  { id: "general", label: I18N_KEYS.GENERAL },
  { id: "custom", label: I18N_KEYS.CUSTOM },
] as const;

export function WatermarkTab(props: TabProps) {
  const id: string = useId();
  const [selectedMode, setSelectedMode]: State<WatermarkMode | undefined> = useState<WatermarkMode>();
  const visibleTabs: readonly ModeTab[] = props.status?.features?.watermarkGeneralTab ? TABS : TABS.slice(1);
  const mode: "general" | "custom" =
    visibleTabs.find((tab) => tab.id === selectedMode)?.id ??
    TABS[props.status?.features?.watermarkGeneralTab ? 0 : 1].id;
  const customAvailable: boolean = props.status?.features?.watermarkCustomAvailable === true;
  return (
    <section>
      <header className="bar">
        <h1>{tr(I18N_KEYS.WATERMARK_REMOVAL)}</h1>
      </header>
      <div className="chips filters" role="tablist" aria-label={tr(I18N_KEYS.WATERMARK_REMOVAL_MODE)}>
        {visibleTabs.map((tab) => (
          <button
            key={tab.id}
            id={`${id}-${tab.id}-tab`}
            aria-controls={`${id}-${tab.id}-panel`}
            type="button"
            role="tab"
            className={"chip action" + (mode === tab.id ? " " + "on" : "")}
            aria-selected={mode === tab.id}
            tabIndex={mode === tab.id ? 0 : -1}
            onClick={() => setSelectedMode(tab.id)}
            onKeyDown={(event) => {
              if (visibleTabs.length < 2 || !["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
              event.preventDefault();
              const target: "general" | "custom" =
                event.key === "Home"
                  ? "general"
                  : event.key === "End"
                    ? "custom"
                    : tab.id === "general"
                      ? "custom"
                      : "general";
              setSelectedMode(target);
              document.getElementById(`${id}-${target}-tab`)?.focus();
            }}
          >
            {tr(tab.label)}
          </button>
        ))}
      </div>
      {visibleTabs.map((tab) => (
        <div
          key={tab.id}
          id={`${id}-${tab.id}-panel`}
          role="tabpanel"
          aria-labelledby={`${id}-${tab.id}-tab`}
          hidden={mode !== tab.id}
        >
          {tab.id === "general" || customAvailable ? (
            <WatermarkWorkspace {...props} mode={tab.id} active={props.active && mode === tab.id} />
          ) : (
            props.status && <p className="panel">{tr(I18N_KEYS.CUSTOM_VIDEO_WATERMARK_REMOVAL)}</p>
          )}
        </div>
      ))}
    </section>
  );
}
