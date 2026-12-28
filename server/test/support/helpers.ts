import type { Config } from "@/modules/shared/domain/valueobject/config";
import type { AccountProfile, FeedPage, FetchedPost, TrendFeed } from "@/modules/trends";
import type { AiWriter } from "@/modules/studio";
import type { BriefGoal } from "@/modules/studio/domain/valueobject/brief-goal";
import type { BriefReference } from "@/modules/studio/domain/valueobject/brief-reference";
import type { MediaFolderStore } from "@/modules/shared/domain/port/media-folder-store";
import type { CharacterProvider } from "@/modules/shared/domain/port/character-provider";
import type { Publisher, PublishRequest } from "@/modules/publishing";
import type { Brief, PostDraft } from "@/modules/studio";
import type { PlatformResult } from "@/modules/publishing";
import type { JsonObject } from "@/modules/shared/domain/valueobject/json-value";
import type { PersonaScope } from "@/app/build";
import type { Mailer, MailMessage, PersonaKeys } from "@/modules/accounts";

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
  connected: boolean = true;
  nearLimit: boolean = false;
  async ready(): Promise<boolean> {
    return this.connected;
  }
  async busy(): Promise<boolean> {
    return this.nearLimit;
  }
  async account(username: string, limit = 25, after: string | null = null): Promise<AccountProfile> {
    return { username, followers: 1000, ...page(this.accounts.get(username) ?? [], limit, after) };
  }
  async hashtag(tag: string, limit = 10, after: string | null = null): Promise<FeedPage> {
    const v: FetchedPost[] | Error = this.tags.get(tag) ?? [];
    if (v instanceof Error) throw v;
    return page(v, limit, after);
  }
}

export class MemoryStore implements MediaFolderStore {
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
  async removeFolder(folder: string): Promise<void> {
    for (const key of [...this.files.keys()]) if (key.startsWith(folder + "/")) this.files.delete(key);
  }
}

export const brief: Brief = { pose: "p", outfit: "o", setting: "s", lighting: "l", camera: "c", mood: "m" };

export class FakeAi implements AiWriter {
  calls: string[] = [];
  kinds: string[] = [];
  references: BriefReference[] = [];
  goals: BriefGoal[] = [];
  async brief(
    reference: BriefReference,
    note: string,
    _persona = "",
    goal: BriefGoal = "remake",
  ): Promise<{ brief: Brief; draft: PostDraft }> {
    this.calls.push("brief:" + note);
    this.kinds.push(reference.type);
    this.references.push(reference);
    this.goals.push(goal);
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
  captionNotes: string[] = [];
  async caption(_brief: Brief | null = null, note = ""): Promise<PostDraft> {
    this.calls.push("caption");
    this.captionNotes.push(note);
    return { caption: "Sunny day", hashtags: ["#Beach", "summer"], altText: "A woman at the beach" };
  }
}

export const persona: CharacterProvider = {
  profile: async () => "Name: Celine Melita",
  look: async () => "",
  characterName: async () => "Celine Melita",
};

export class FakePublisher implements Publisher {
  requests: PublishRequest[] = [];
  connected: boolean = true;
  check: Publisher["check"] = () => [];
  constructor(
    readonly platform: string,
    public result: Partial<PlatformResult> = {},
  ) {}
  get name(): string {
    return this.platform.charAt(0).toUpperCase() + this.platform.slice(1);
  }
  async ready(): Promise<boolean> {
    return this.connected;
  }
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
  meta: { version: "v26.0" },
  socialOAuth: {
    tiktok: { clientId: "", clientSecret: "", redirectUri: "" },
    youtube: { clientId: "", clientSecret: "", redirectUri: "" },
    meta: { clientId: "", clientSecret: "", redirectUri: "" },
  },
  webhooks: { meta: { verifyToken: "" } },
  gemini: { apiKey: "", textModels: ["m"], limits: {} },
  media: { quality: "standard" },
  imageGen: { refDir: "" },
  features: { watermarkGeneralTab: process.env.FEATURE_WATERMARK_GENERAL_TAB !== "false" },
  trends: { accountPage: 25, hashtagPage: 10, accountEveryHours: 0, hashtagEveryHours: 0, accountPriority: 2 },
  publicMediaBaseUrl: null,
  appSecret: "test-secret",
  appUrl: null,
  clientIpHeader: null,
  mail: { resendApiKey: "", from: "" },
  signupOpen: true,
  storageLimitBytes: 250 * 1024 * 1024,
});

/** The saved keys a test config stands for (gemini.apiKey also feeds the watermark tool, so tests set it on the config). */
export function keysFromConfig(config: Config): PersonaKeys {
  return config.gemini.apiKey ? { GEMINI_API_KEY: config.gemini.apiKey } : {};
}

/** The owner persona's scope for buildContainer in tests (keys are kept in memory). */
export function ownerScope(
  id: string = "owner",
  legacy: boolean = id === "owner",
  keyValues: PersonaKeys = {},
): PersonaScope {
  const keys: Map<string, string> = new Map();
  const disabledPlugins: Set<string> = new Set();
  return {
    id,
    legacy,
    operator: legacy,
    keyValues,
    disabledPlugins,
    featureChoices: {},
    setFeatureChoice: async () => undefined,
    webhookAccounts: { replace: async () => undefined, live: async () => false },
    setPluginEnabled: async (pluginId: string, enabled: boolean) => {
      if (enabled) disabledPlugins.delete(pluginId);
      else disabledPlugins.add(pluginId);
    },
    keys: {
      list: async () => [],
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
  readonly delivers: boolean = true;
  sent: MailMessage[] = [];
  async send(message: MailMessage): Promise<void> {
    this.sent.push(message);
  }
}
