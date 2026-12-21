export type ReferenceImage = {
  bytes: Uint8Array;
  mimeType: string;
  name: string;
};

export type GenerateImageInput = {
  prompt: string;
  references: ReferenceImage[];
  width: number;
  height: number;
};

export type GeneratedImage = {
  bytes: Uint8Array;
  mimeType: string;
  width: number;
  height: number;
};
