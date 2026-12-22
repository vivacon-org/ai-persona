import type { Issue } from "@/modules/publishing/domain/valueobject/issue";
import type { Platform } from "@/modules/publishing/domain/valueobject/platform";
import type { PlatformResult } from "@/modules/publishing/domain/valueobject/platform-result";
import type { PostFacts } from "@/modules/publishing/domain/valueobject/post-facts";
import type { PublishRequest } from "@/modules/publishing/domain/valueobject/publish-request";

/** Posts to one network. A plugin provides one per network it can publish to. */
export interface Publisher {
  readonly platform: Platform;
  readonly name: string;
  /** Whether an account is connected (no call to the network). */
  ready(): Promise<boolean>;
  /** The network's own rules: "error" blocks auto-publishing, "warn" is advice. No I/O. */
  check(post: PostFacts): Issue[];
  publish(req: PublishRequest): Promise<PlatformResult>;
}
