import type { Feature } from "./feature";
import type { Service } from "./service";

export type Status = {
  /** The integrations that are turned on. */
  services: Service[];
  /** What the app can do with them. */
  capabilities: Feature[];
  hashtagsThisWeek: number;
  autoPublish: boolean;
  accountEveryHours: number;
  hashtagEveryHours: number;
  accountPriority: number;
  quotaResetsAt: number;
  features?: { watermarkGeneralTab?: boolean; watermarkCustomAvailable?: boolean; videoDownload?: boolean };
};
