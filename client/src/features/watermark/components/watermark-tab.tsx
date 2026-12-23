export { StudioWatermark } from "./studio-watermark";
import { PageHeader, Surface, TabList } from "@/shared/components";
import { I18N_KEYS, tr } from "@/shared/i18n";
import type { State, TabProps } from "@/shared/types";
import { useId, useState, type JSX } from "react";
import type { WatermarkMode } from "@/features/watermark/types";
import { WatermarkWorkspace } from "./watermark-workspace";

type ModeTab = { readonly id: WatermarkMode; readonly label: I18N_KEYS.TranslationKey };
const TABS: readonly [ModeTab, ModeTab] = [
  { id: "general", label: I18N_KEYS.GENERAL },
  { id: "custom", label: I18N_KEYS.CUSTOM },
] as const;

export function WatermarkTab(props: TabProps): JSX.Element {
  const id: string = useId();
  const [selectedMode, setSelectedMode]: State<WatermarkMode | undefined> = useState<WatermarkMode>();
  const visibleTabs: readonly ModeTab[] = props.status?.features?.watermarkGeneralTab ? TABS : TABS.slice(1);
  const mode: "general" | "custom" =
    visibleTabs.find((tab) => tab.id === selectedMode)?.id ??
    TABS[props.status?.features?.watermarkGeneralTab ? 0 : 1].id;
  const customAvailable: boolean = props.status?.features?.watermarkCustomAvailable === true;
  return (
    <section>
      <PageHeader title={tr(I18N_KEYS.WATERMARK_REMOVAL)} />
      <TabList
        id={id}
        label={tr(I18N_KEYS.WATERMARK_REMOVAL_MODE)}
        options={visibleTabs.map((tab) => ({ value: tab.id, label: tr(tab.label) }))}
        value={mode}
        onChange={setSelectedMode}
      />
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
            props.status && <Surface as="p">{tr(I18N_KEYS.CUSTOM_VIDEO_WATERMARK_REMOVAL)}</Surface>
          )}
        </div>
      ))}
    </section>
  );
}
