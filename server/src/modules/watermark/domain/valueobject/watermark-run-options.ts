export type WatermarkRunOptions =
  | { model: string; effort?: string | null; minutes: number | null }
  | { scriptId: string; minutes: number | null };
