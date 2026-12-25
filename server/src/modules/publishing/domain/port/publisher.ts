import type { Issue } from "@/modules/publishing/domain/valueobject/issue";
import type { PublicationFormat } from "@/modules/publishing/domain/valueobject/publication-format";
import type { Platform } from "@/modules/publishing/domain/valueobject/platform";
import type { PlatformResult } from "@/modules/publishing/domain/valueobject/platform-result";
import type { PostFacts } from "@/modules/publishing/domain/valueobject/post-facts";
import type { PublishRequest } from "@/modules/publishing/domain/valueobject/publish-request";

/** Posts to one network. A plugin provides one per network it can publish to. */
export interface Publisher {
  readonly platform: Platform;
  readonly name: string;
  /** The kinds of post it takes. Left out: all of them. */
  readonly formats?: readonly PublicationFormat[];
  /** False: a carousel may hold pictures only. */
  readonly carouselVideos?: boolean;
  /** Whether an account is connected (no call to the network). */
  ready(): Promise<boolean>;
  /** The network's own rules: "error" blocks auto-publishing, "warn" is advice. No I/O. */
  check(post: PostFacts): Issue[];
  /**
   * Throws when nothing was posted, so that trying again is safe. When the answer to the step that makes the post public
   * is lost, it asks the network what happened, and throws UnansweredError if that stays unknown.
   */
  publish(req: PublishRequest): Promise<PlatformResult>;
}
