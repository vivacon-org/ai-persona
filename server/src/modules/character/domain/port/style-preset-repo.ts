import type { StylePreset } from "@/modules/character/domain/entity/style-preset";

export interface StylePresetRepo {
  /** Oldest first. */
  list(): Promise<StylePreset[]>;
  find(id: string): Promise<StylePreset | null>;
  save(preset: StylePreset): Promise<void>;
  remove(id: string): Promise<void>;
}
