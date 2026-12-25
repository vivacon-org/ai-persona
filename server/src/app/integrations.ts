import type { FeatureChoices, PersonaKeys } from "@/modules/accounts";
import type { InboxChannel } from "@/modules/inbox";
import type { ImageGenerator, VideoGenerator } from "@/modules/character";
import type { AnalyticsSource, InsightsFeed, Publisher } from "@/modules/publishing";
import type { SettingsRepo } from "@/modules/shared/domain/port/settings-repo";
import type { TextAi } from "@/modules/shared/domain/port/text-ai";
import { DomainError } from "@/modules/shared/domain/valueobject/domain-error";
import { errorMessage } from "@/modules/shared/domain/util/error-message";
import type { TrendFeed } from "@/modules/trends";
import type { VideoDownloader } from "@/modules/studio";
import type { PluginContext } from "@/plugins/model/plugin-context";
import type { PluginState } from "@/plugins/model/plugin-state";
import type { Plugin } from "@/plugins/plugin";
import { FeatureProviders } from "./feature-providers";
import type { FeatureView } from "./feature-view";
import type { PluginEntry } from "./plugin-entry";
import type { ServiceView } from "./service-view";

/** The core's ports, served by whichever providers the persona connected and chose. */
export type IntegrationAdapters = {
  textAi: TextAi;
  imageGenerator: ImageGenerator;
  videoGenerator: VideoGenerator;
  trendFeed: TrendFeed;
  publishers: readonly Publisher[];
  insightsFeeds: readonly InsightsFeed[];
  analyticsSources: readonly AnalyticsSource[];
  inboxChannels: readonly InboxChannel[];
  /** Null: no plugin that is on can download videos. */
  videoDownloader: VideoDownloader | null;
};

/** One persona's plugins: what they provide, which are on, and their Test button. */
export type Integrations = {
  plugins: readonly Plugin[];
  adapters: IntegrationAdapters;
  enabled(pluginId: string): boolean;
  /** Never throws: the message is shown next to the Test button. */
  test(pluginId: string): Promise<{ ok: boolean; message: string }>;
  /** Every part of the app that needs a provider, and which ones can serve it. */
  features(): Promise<FeatureView[]>;
  /** The plugins that are on, with their usage. */
  services(): Promise<ServiceView[]>;
  sync(force?: boolean): Promise<void>;
};

export type IntegrationsInput = {
  plugins: readonly Plugin[];
  /** The persona's decrypted keys; each plugin only gets its own fields. */
  keys: PersonaKeys;
  /** Plugins the persona turned off: built without credentials or a linked account, so they do nothing. */
  disabled: ReadonlySet<string>;
  /** Which provider the persona chose for each part of the app. */
  choices: FeatureChoices;
  linkedAccounts: {
    linked(provider: string): Promise<boolean>;
    scope(provider: string): Promise<string | null>;
    token(provider: string, rejected?: string): Promise<{ token: string; expiresAt: number | null } | null>;
  };
  /** Where plugins keep their state, each under its own prefix. */
  settingsRepo: SettingsRepo;
  context: Omit<PluginContext, "credentials" | "linkedAccount" | "state">;
};

/** A plugin's own corner of the persona's settings: it cannot read linked accounts or another plugin's values. */
function pluginState(settingsRepo: SettingsRepo, pluginId: string): PluginState {
  const key = (name: string): string => `state.plugin.${pluginId}.${name}`;
  return {
    get: (name) => settingsRepo.get(key(name)),
    set: (name, value) => settingsRepo.set(key(name), value),
  };
}

function buildEntry(plugin: Plugin, input: IntegrationsInput): PluginEntry {
  const { id, credentials: fields, oauth } = plugin.manifest;
  const enabled: boolean = !input.disabled.has(id);
  const credentials: Record<string, string> = {};
  if (enabled)
    for (const field of fields) {
      const value: string | undefined = input.keys[field.name];
      if (value) credentials[field.name] = value;
    }
  const { linkedAccounts } = input;
  const instance = plugin.create({
    ...input.context,
    aiBinding: enabled ? input.context.aiBinding : null,
    browserJobs: enabled && plugin.manifest.browser ? input.context.browserJobs : null,
    state: pluginState(input.settingsRepo, id),
    credentials,
    linkedAccount:
      enabled && oauth
        ? {
            linked: () => linkedAccounts.linked(id),
            scope: () => linkedAccounts.scope(id),
            token: (rejected) => linkedAccounts.token(id, rejected),
          }
        : null,
  });
  return { plugin, enabled, instance };
}

/** The provider is looked up on each call: an account may be linked or unlinked while the container lives. */
function chosenAdapters(providers: FeatureProviders): Omit<IntegrationAdapters, "videoDownloader"> {
  return {
    textAi: {
      listModels: async () => (await providers.one("text-ai", "textAi")).listModels(),
      json: async (request) => (await providers.one("text-ai", "textAi")).json(request),
    },
    imageGenerator: {
      ready: () => providers.available("image-ai"),
      generate: async (input) => (await providers.one("image-ai", "imageAi")).generate(input),
    },
    videoGenerator: {
      ready: () => providers.available("video-ai"),
      generate: async (input) => (await providers.one("video-ai", "videoAi")).generate(input),
    },
    trendFeed: {
      ready: () => providers.available("trends"),
      busy: async () => (await providers.one("trends", "trends")).busy(),
      account: async (...args) => (await providers.one("trends", "trends")).account(...args),
      hashtag: async (...args) => (await providers.one("trends", "trends")).hashtag(...args),
    },
    publishers: providers.many("publish", "publishers"),
    insightsFeeds: providers.many("analytics", "insights"),
    analyticsSources: providers.many("analytics", "analytics"),
    inboxChannels: providers.many("inbox", "inbox"),
  };
}

/** Each link goes to the plugin that knows it. */
function linkDownloader(entries: readonly PluginEntry[]): VideoDownloader | null {
  const downloaders: VideoDownloader[] = entries.flatMap(({ instance }) => instance.adapters.videoDownloader ?? []);
  if (!downloaders.length) return null;
  const forLink = (link: string): VideoDownloader => {
    const downloader: VideoDownloader | undefined = downloaders.find((item) => item.handles(link));
    if (!downloader) throw new DomainError("No connected service can download this link");
    return downloader;
  };
  return {
    handles: (link) => downloaders.some((item) => item.handles(link)),
    locate: async (link) => forLink(link).locate(link),
    download: async (link, maxBytes) => forLink(link).download(link, maxBytes),
  };
}

/** Builds every plugin for one persona (no I/O) and connects the core's ports to them. */
export function buildIntegrations(input: IntegrationsInput): Integrations {
  const entries: PluginEntry[] = input.plugins.map((plugin) => buildEntry(plugin, input));
  const enabled: PluginEntry[] = entries.filter((entry) => entry.enabled);
  const providers: FeatureProviders = new FeatureProviders(entries, input.choices);
  return {
    plugins: input.plugins,
    adapters: { ...chosenAdapters(providers), videoDownloader: linkDownloader(enabled) },
    enabled: (pluginId: string): boolean => enabled.some((entry) => entry.plugin.manifest.id === pluginId),
    async test(pluginId: string): Promise<{ ok: boolean; message: string }> {
      const entry: PluginEntry | undefined = entries.find((item) => item.plugin.manifest.id === pluginId);
      if (!entry) return { ok: false, message: "Unknown integration" };
      if (!entry.enabled) return { ok: false, message: "This integration is turned off." };
      try {
        return { ok: true, message: await entry.instance.test() };
      } catch (error) {
        return { ok: false, message: errorMessage(error) };
      }
    },
    features: () => providers.views(),
    services: () =>
      Promise.all(
        enabled.map(async ({ plugin: { manifest }, instance }) => ({
          id: manifest.id,
          name: manifest.name,
          category: manifest.category,
          connected: await instance.connected().catch(() => false),
          usage: (await instance.usage?.()) ?? null,
        })),
      ),
    async sync(force: boolean = false): Promise<void> {
      await Promise.all(enabled.map((entry) => entry.instance.sync?.(force)));
    },
  };
}
