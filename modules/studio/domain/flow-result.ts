export enum ResultStatus {
  PENDING = "pending",
  GOOD = "good",
  DISCARDED = "discarded",
}

/** One image made in Google Flow for a candidate. */
export interface FlowResult {
  id: string;
  candidateId: string;
  mediaIndex: number | null; // which image of the post it was made from
  file: string; // relative to the media folder
  width?: number | null; // pixels, measured in the browser at upload
  height?: number | null;
  bytes?: number | null;
  status: `${ResultStatus}`;
  createdAt: number;
  statusAt?: number | null; // when the status last changed (old images: null)
}

export interface ResultRepo {
  find(id: string): Promise<FlowResult | null>;
  findMany(ids: string[]): Promise<Map<string, FlowResult>>;
  list(): Promise<FlowResult[]>;
  save(r: FlowResult): Promise<void>;
  remove(id: string): Promise<void>;
  removeMany(ids: string[]): Promise<void>;
}
