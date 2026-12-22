import type { Config } from "@/modules/shared/domain/valueobject/config";
import type { AccountProfile, FeedPage, FetchedPost, TrendFeed } from "@/modules/trends";
import type { AiWriter } from "@/modules/studio";
import type { MediaStore } from "@/modules/shared/domain/port/media-store";
import type { PersonaProvider } from "@/modules/shared/domain/port/persona-provider";
import type { Publisher, PublishRequest } from "@/modules/publishing";
import type { Brief, PostDraft } from "@/modules/studio";
import type { PlatformResult } from "@/modules/publishing";
import type { JsonObject } from "@/modules/shared/domain/valueobject/json-value";
import type { TenantScope } from "@/app/build";
import type { Mailer, MailMessage, TenantKeys } from "@/modules/accounts";

export const HOUR = 3_600_000;

export function readJson<T = JsonObject>(res: Response): Promise<T> {
  return res.json() as Promise<T>;
}

export class FakeClock {
  constructor(public t: number = Date.UTC(2026, 11, 10, 12)) {}
  now: () => number = () => this.t;
  advance(ms: number): void {
    this.t += ms;
  }
}

export function fetched(id: string, over: Partial<FetchedPost> = {}): FetchedPost {
  return {
    id,
    username: "tina",
    permalink: `https://instagram.com/p/${id}`,
    mediaType: "IMAGE",
    productType: "FEED",
    caption: "hi #ootd",
    postedAt: Date.UTC(2026, 11, 10, 10),
    media: [{ type: "IMAGE", url: `https://cdn/${id}.jpg`, thumbnailUrl: null }],
    likes: 100,
    comments: 10,
    ...over,
  };
}

/** Pages like Meta: the bookmark is just the next start index. */
function page(all: FetchedPost[], limit: number, after: string | null) {
  const from: number = after ? Number(after) : 0;
  return { posts: all.slice(from, from + limit), next: from + limit < all.length ? String(from + limit) : null };
}

export class FakeFeed implements TrendFeed {
  accounts: Map<string, FetchedPost[]> = new Map<string, FetchedPost[]>();
  tags: Map<string, FetchedPost[] | Error> = new Map<string, FetchedPost[] | Error>();
  async account(username: string, limit = 25, after: string | null = null): Promise<AccountProfile> {
    return { username, followers: 1000, ...page(this.accounts.get(username) ?? [], limit, after) };
  }
  async hashtag(tag: string, limit = 10, after: string | null = null): Promise<FeedPage> {
    const v: FetchedPost[] | Error = this.tags.get(tag) ?? [];
    if (v instanceof Error) throw v;
    return page(v, limit, after);
  }
}

export class MemoryStore implements MediaStore {
  files: Map<string, Uint8Array<ArrayBufferLike>> = new Map<string, Uint8Array>();
  constructor(
    public base: string | null = null,
    public broken: Set<string> = new Set<string>(),
  ) {}
  async fetchRemote(url: string): Promise<NodeJS.NonSharedUint8Array> {
    if (this.broken.has(url)) throw new Error("expired");
    return new TextEncoder().encode(url);
  }
  async put(key: string, bytes: Uint8Array): Promise<string> {
    this.files.set(key, bytes);
    return key;
  }
  async read(key: string): Promise<Uint8Array<ArrayBufferLike>> {
    const b: Uint8Array<ArrayBufferLike> | undefined = this.files.get(key);
    if (!b) throw new Error("missing");
    return b;
  }
  publicUrl(key: string): string | null {
    return this.base ? `${this.base}/${key}` : null;
  }
  async remove(key: string): Promise<void> {
    this.files.delete(key);
  }
}

export const brief: Brief = { pose: "p", outfit: "o", setting: "s", lighting: "l", camera: "c", mood: "m" };

export class FakeAi implements AiWriter {
  calls: string[] = [];
  kinds: string[] = [];
  frameCounts: number[] = [];
  async brief(
    image: Uint8Array | Uint8Array[] | null,
    note: string,
    _persona = "",
    kind = "image",
  ): Promise<{ brief: Brief; draft: PostDraft }> {
    this.calls.push("brief:" + note);
    this.kinds.push(kind);
    this.frameCounts.push(!image ? 0 : Array.isArray(image) ? image.length : 1);
    const n: number = this.calls.filter((c) => c.startsWith("brief:")).length;
    return {
      brief,
      draft: {
        caption: n === 1 ? "Golden hour" : `Golden hour ${n}`,
        hashtags: ["#Sunset", "sunset", "ootd"],
        altText: "A woman at sunset",
      },
    };
  }
  async caption(): Promise<PostDraft> {
    this.calls.push("caption");
    return { caption: "Sunny day", hashtags: ["#Beach", "summer"], altText: "A woman at the beach" };
  }
}

export const persona: PersonaProvider = {
  profile: async () => "Name: Celine Melita",
  look: async () => "",
  characterName: async () => "Celine Melita",
};

export class FakePublisher implements Publisher {
  requests: PublishRequest[] = [];
  constructor(
    readonly platform: "instagram" | "facebook",
    public result: Partial<PlatformResult> = {},
  ) {}
  async publish(req: PublishRequest): Promise<PlatformResult> {
    this.requests.push(req);
    return { platform: this.platform, ok: true, id: "m1", permalink: "https://instagram.com/p/x", ...this.result };
  }
}

export const testConfig: (root: string) => Config = (root: string): Config => ({
  root,
  dataDir: root + "/web-data",
  port: 0,
  localJobs: true,
  buildCommit: null,
  meta: { token: "", igUserId: "", pageId: "", version: "v26.0" },
  youtube: { token: "" },
  socialOAuth: {
    tiktok: { clientId: "", clientSecret: "", redirectUri: "" },
    youtube: { clientId: "", clientSecret: "", redirectUri: "" },
    meta: { clientId: "", clientSecret: "", redirectUri: "" },
  },
  webhooks: { meta: { verifyToken: "" } },
  gemini: { apiKey: "", textModels: ["m"], limits: {} },
  imageGen: { accountId: "", apiToken: "", refDir: "" },
  features: { watermarkGeneralTab: process.env.FEATURE_WATERMARK_GENERAL_TAB !== "false" },
  trends: { accountPage: 25, hashtagPage: 10, accountEveryHours: 0, hashtagEveryHours: 0, accountPriority: 2 },
  publicMediaBaseUrl: null,
  appSecret: "test-secret",
  appUrl: null,
  mail: { resendApiKey: "", from: "" },
  signupOpen: true,
});

/** The keys a test config stands for (tests set them on the config, as tenantConfig would from saved keys). */
export function keysFromConfig(config: Config): TenantKeys {
  const keys: Record<string, string> = {
    META_ACCESS_TOKEN: config.meta.token,
    META_IG_USER_ID: config.meta.igUserId,
    META_PAGE_ID: config.meta.pageId,
    YOUTUBE_ACCESS_TOKEN: config.youtube.token,
    YOUTUBE_CLIENT_ID: config.youtube.clientId ?? "",
    YOUTUBE_CLIENT_SECRET: config.youtube.clientSecret ?? "",
    YOUTUBE_REFRESH_TOKEN: config.youtube.refreshToken ?? "",
    GEMINI_API_KEY: config.gemini.apiKey,
    CLOUDFLARE_ACCOUNT_ID: config.imageGen?.accountId ?? "",
    CLOUDFLARE_API_TOKEN: config.imageGen?.apiToken ?? "",
  };
  return Object.fromEntries(Object.entries(keys).filter(([, value]) => value));
}

/** The owner tenant's scope for buildContainer in tests (keys are kept in memory). */
export function ownerScope(
  id: string = "owner",
  legacy: boolean = id === "owner",
  keyValues: TenantKeys = {},
): TenantScope {
  const keys: Map<string, string> = new Map();
  const disabledPlugins: Set<string> = new Set();
  return {
    id,
    legacy,
    keyValues,
    disabledPlugins,
    webhookAccounts: { replace: async () => undefined, live: async () => false },
    setPluginEnabled: async (pluginId: string, enabled: boolean) => {
      if (enabled) disabledPlugins.delete(pluginId);
      else disabledPlugins.add(pluginId);
    },
    keys: {
      list: async () => [],
      set: async (name: string, value: string) => void keys.set(name, value),
      remove: async (name: string) => void keys.delete(name),
      update: async (values: Record<string, string | null>) => {
        for (const [name, value] of Object.entries(values)) {
          if (value === null) keys.delete(name);
          else keys.set(name, value);
        }
      },
    },
  };
}

/** Collects the emails the app sends (password reset links). */
export class MemoryMailer implements Mailer {
  sent: MailMessage[] = [];
  async send(message: MailMessage): Promise<void> {
    this.sent.push(message);
  }
}
