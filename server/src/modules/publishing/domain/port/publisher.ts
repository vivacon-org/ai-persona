import type { PlatformResult } from "@/modules/publishing/domain/valueobject/platform-result";
import type { Platform } from "@/modules/publishing/domain/valueobject/platform";
import type { PublishRequest } from "@/modules/publishing/domain/valueobject/publish-request";

export interface Publisher {
  readonly platform: Platform;
  publish(req: PublishRequest): Promise<PlatformResult>;
}
