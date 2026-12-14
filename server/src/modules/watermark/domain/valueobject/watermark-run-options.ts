export type WatermarkRunOptions =
  | { model: string; effort?: string | null }
  | { scriptId: string; scriptVersion?: number };
