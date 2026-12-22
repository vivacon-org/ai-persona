/** A reusable look and feel ("Cozy", "Action"…) the owner picks when writing a prompt or generating an image. */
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
