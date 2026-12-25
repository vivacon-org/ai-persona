export type LogScalar = string | number | boolean | null | undefined;
export type LogData = Record<string, LogScalar | LogScalar[]>;

export type HashtagSlot = {
  name: string;
  lastUsedAt: number;
  freeAt: number;
};

export type Growth = {
  sourceId: string;
  followers: number;
  before: number | null;
  beforeAt: number | null;
};

export type { BrowserLink } from "./browser-link";
export type { Integration } from "./integration";
export type { SocialConnection } from "./social-connection";
export type { TwoFactorSetup, TwoFactorStatus } from "./two-factor";
export type { StorageView, StoredFile } from "./storage";
