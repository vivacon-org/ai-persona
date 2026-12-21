/** One picture that illustrates the character. Pinned images are sent to the image model as identity references. */
export type PersonaMedia = {
  id: string;
  kind: "image" | "video";
  file: string;
  note: string;
  reference: boolean;
  width: number | null;
  height: number | null;
  bytes: number | null;
  createdAt: number;
};

/** A reusable look and feel, picked when writing a prompt or generating an image. */
export type StylePreset = {
  id: string;
  name: string;
  emoji: string;
  mood: string;
  wardrobe: string;
  setting: string;
  camera: string;
  createdAt: number;
};

export type PresetDraft = Pick<StylePreset, "name" | "emoji" | "mood" | "wardrobe" | "setting" | "camera">;

export type PersonaLibrary = {
  media: PersonaMedia[];
  presets: StylePreset[];
  generation: { enabled: boolean; references: number };
  limits: { media: number; references: number; presets: number };
};
