import type { JSX } from "react";
import { I18N_KEYS, tr } from "@/shared/i18n";
import type { TabProps } from "@/shared/types";
import { PageHeader } from "@/shared/components";
import { usePersonaLibrary } from "../api/use-persona-library";
import { CharacterPanel } from "./character-panel";
import { GalleryPanel } from "./gallery-panel";
import { ImaginePanel } from "./imagine-panel";
import { PresetsPanel } from "./presets-panel";

/** Everything that defines the character: who she is, what she looks like, and the styles she is shot in. */
export function PersonaTab({ notify, active, status, go }: TabProps): JSX.Element {
  const { data, refetch }: ReturnType<typeof usePersonaLibrary> = usePersonaLibrary(active, notify);
  const reload: () => Promise<void> = async () => {
    await refetch();
  };
  return (
    <section>
      <PageHeader title={tr(I18N_KEYS.PERSONA)} description={tr(I18N_KEYS.WHO_SHE_WHAT_SHE)} />
      <CharacterPanel notify={notify} active={active} />
      <GalleryPanel library={data} notify={notify} reload={reload} />
      <PresetsPanel library={data} notify={notify} reload={reload} />
      <ImaginePanel library={data} notify={notify} reload={reload} status={status} go={go} />
    </section>
  );
}
