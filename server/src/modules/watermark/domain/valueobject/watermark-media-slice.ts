export interface WatermarkMediaSlice {
  bytes: Uint8Array;
  total: number;
  start: number;
  end: number;
  partial: boolean;
  mime: string;
  name: string;
}
