export type LogScalar = string | number | boolean | null | undefined;
export type LogData = Record<string, LogScalar | LogScalar[]>;

export interface HashtagSlot {
  name: string;
  lastUsedAt: number;
  freeAt: number;
}

export interface Growth {
  sourceId: string;
  followers: number;
  before: number | null;
  beforeAt: number | null;
}
