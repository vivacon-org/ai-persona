import type { PlatformResult } from "../valueobject/platform-result";
import type { Platform } from "../valueobject/publication-status";
import type { PublishRequest } from "../valueobject/publish-request";

export interface Publisher {
  readonly platform: Platform;
  publish(req: PublishRequest): Promise<PlatformResult>;
}
