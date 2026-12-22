import type { TenantKeys } from "@/modules/accounts";
import type { ImageGenerator } from "@/modules/persona";
import { errorMessage } from "@/modules/shared/domain/util/error-message";
import type { GeminiClient } from "@/modules/shared/infra/client/model/gemini-client";
import type { MetaClient } from "@/modules/shared/infra/client/model/meta-client";
import type { TiktokClient } from "@/modules/shared/infra/client/model/tiktok-client";
import type { YoutubeClient } from "@/modules/shared/infra/client/model/youtube-client";
import type { LinkedAccounts } from "@/plugins/model/linked-accounts";
import type { PluginAdapters } from "@/plugins/model/plugin-adapters";
import type { PluginContext } from "@/plugins/model/plugin-context";
import type { PluginInstance } from "@/plugins/model/plugin-instance";
import type { Plugin } from "@/plugins/plugin";
import { PLUGINS } from "@/plugins/registry";

/** The clients the core uses, each from the plugin that provides it. */
export type IntegrationClients = {
  metaClient: MetaClient;
  youtubeClient: YoutubeClient;
  tiktokClient: TiktokClient;
  geminiClient: GeminiClient;
  /** Null when no enabled plugin can make images (Studio then says so). */
  imageGenerator: ImageGenerator | null;
};

/** One tenant's plugins: what they provide, which are on, and their Test button. */
export type Integrations = {
  clients: IntegrationClients;
  enabled(pluginId: string): boolean;
  /** Never throws: the message is shown next to the Test button. */
  test(pluginId: string): Promise<{ ok: boolean; message: string }>;
};

export type IntegrationsInput = {
  /** The tenant's decrypted keys; each plugin only gets its own fields. */
  keys: TenantKeys;
  /** Plugins the tenant turned off: built without credentials or linked accounts, so they do nothing. */
  disabled: ReadonlySet<string>;
  linkedAccounts: LinkedAccounts;
  serverImageGenerator: ImageGenerator | null;
  context: Omit<PluginContext, "credentials" | "linkedAccounts" | "serverImageGenerator">;
  plugins?: readonly Plugin[];
};

type Entry = { plugin: Plugin; enabled: boolean; instance: PluginInstance };

/** Builds every plugin for one tenant (no I/O) and picks, for each adapter, the first enabled plugin providing it. */
export function buildIntegrations(input: IntegrationsInput): Integrations {
  const entries: Entry[] = (input.plugins ?? PLUGINS).map((plugin) => {
    const enabled: boolean = !input.disabled.has(plugin.manifest.id);
    const credentials: Record<string, string> = {};
    if (enabled)
      for (const field of plugin.manifest.credentials) {
        const value: string | undefined = input.keys[field.name];
        if (value) credentials[field.name] = value;
      }
    const instance: PluginInstance = plugin.create({
      ...input.context,
      credentials,
      linkedAccounts: enabled && plugin.manifest.oauth ? input.linkedAccounts : null,
      serverImageGenerator: enabled ? input.serverImageGenerator : null,
    });
    return { plugin, enabled, instance };
  });

  /** An enabled plugin's adapter first; otherwise a disabled one's, which is built without credentials (not configured). */
  function adapter<K extends keyof PluginAdapters>(key: K): NonNullable<PluginAdapters[K]> {
    const found: PluginAdapters[K] | undefined =
      entries.find((entry) => entry.enabled && entry.instance.adapters[key])?.instance.adapters[key] ??
      entries.find((entry) => entry.instance.adapters[key])?.instance.adapters[key];
    if (!found) throw new Error(`No plugin provides ${key}`);
    return found;
  }

  return {
    clients: {
      metaClient: adapter("metaGraph"),
      youtubeClient: adapter("youtubeData"),
      tiktokClient: adapter("tiktokVideos"),
      geminiClient: adapter("textAi"),
      imageGenerator:
        entries.find((entry) => entry.enabled && entry.instance.adapters.imageAi)?.instance.adapters.imageAi ?? null,
    },
    enabled: (pluginId: string): boolean =>
      entries.some((entry) => entry.plugin.manifest.id === pluginId && entry.enabled),
    async test(pluginId: string): Promise<{ ok: boolean; message: string }> {
      const entry: Entry | undefined = entries.find((item) => item.plugin.manifest.id === pluginId);
      if (!entry) return { ok: false, message: "Unknown integration" };
      if (!entry.enabled) return { ok: false, message: "This integration is turned off." };
      try {
        return { ok: true, message: await entry.instance.test() };
      } catch (error) {
        return { ok: false, message: errorMessage(error) };
      }
    },
  };
}
