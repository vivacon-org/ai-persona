import { expect } from "vitest";
import type { PluginAdapters } from "@/plugins/model/plugin-adapters";
import type { PluginCapability } from "@/plugins/model/plugin-capability";
import type { PluginContext } from "@/plugins/model/plugin-context";
import type { PluginInstance } from "@/plugins/model/plugin-instance";
import type { Plugin } from "@/plugins/plugin";

/** A plugin context with no credentials and in-memory settings (no network, no database). */
export function emptyPluginContext(credentials: Record<string, string> = {}): PluginContext {
  const settings: Map<string, string> = new Map();
  return {
    personaId: "contract",
    config: {
      metaGraphVersion: "v26.0",
      media: { quality: "standard" },
      gemini: { textModels: [], limits: {} },
    },
    credentials,
    linkedAccount: null,
    state: {
      get: async (name: string) => settings.get(name) ?? null,
      set: async (name: string, value: string) => void settings.set(name, value),
    },
    quotaLimiter: {
      acquire: async () => undefined,
      usedToday: async () => 0,
      usedTodayAll: async () => ({}),
      prune: async () => undefined,
    },
    hashtagCache: {
      id: async () => null,
      usedSince: async () => 0,
      window: async () => [],
      save: async () => undefined,
      markUsed: async () => undefined,
    },
    aiBinding: null,
    browserJobs: null,
    clock: { now: () => 0 },
  };
}

/** The adapter that proves each capability ("insights" is an extra of "analytics"). */
const CAPABILITY_ADAPTERS: Record<PluginCapability, readonly (keyof PluginAdapters)[]> = {
  publish: ["publishers"],
  analytics: ["analytics"],
  trends: ["trends"],
  inbox: ["inbox"],
  "text-ai": ["textAi"],
  "image-ai": ["imageAi"],
  "video-ai": ["videoAi"],
};

/** What every plugin must do: a valid manifest, a build without I/O, and a Test that fails readably without keys. */
export async function expectPluginContract(plugin: Plugin): Promise<void> {
  const { manifest } = plugin;
  expect(manifest.id).toMatch(/^[a-z][a-z0-9-]*$/);
  expect(manifest.name.trim()).not.toBe("");
  expect(manifest.description.trim()).not.toBe("");
  if (manifest.docsUrl) expect(manifest.docsUrl).toMatch(/^https:\/\//);
  for (const field of manifest.credentials) {
    expect(field.name, `${manifest.id}: key names are upper snake case`).toMatch(/^[A-Z][A-Z0-9_]*$/);
    expect(field.label.trim()).not.toBe("");
  }
  expect(new Set(manifest.credentials.map((field) => field.name)).size).toBe(manifest.credentials.length);
  expect(
    manifest.credentials.length > 0 || manifest.oauth !== undefined || manifest.browser === true,
    `${manifest.id}: needs keys, OAuth or the user's browser`,
  ).toBe(true);
  const provider = plugin.oauth?.(emptyPluginContext().config);
  expect(provider?.id, `${manifest.id}: the OAuth provider has the plugin's id`).toBe(
    manifest.oauth ? manifest.id : undefined,
  );
  const instance: PluginInstance = plugin.create(emptyPluginContext());
  expect(await instance.connected(), `${manifest.id}: not connected without credentials`).toBe(false);
  for (const [capability, adapters] of Object.entries(CAPABILITY_ADAPTERS))
    for (const adapter of adapters)
      expect(
        instance.adapters[adapter] !== undefined,
        `${manifest.id}: "${capability}" and the ${adapter} adapter go together`,
      ).toBe(manifest.capabilities.includes(capability as PluginCapability));
  const networks = [
    ...(instance.adapters.publishers ?? []),
    ...(instance.adapters.analytics ?? []),
    ...(instance.adapters.inbox ?? []),
  ];
  for (const network of networks) {
    expect(network.platform).toMatch(/^[a-z][a-z0-9-]*$/);
    expect(network.name.trim()).not.toBe("");
    expect(await network.ready(), `${manifest.id}: ${network.platform} is not ready without credentials`).toBe(false);
  }
  const outcome: string | Error = await instance
    .test()
    .catch((error: unknown) => (error instanceof Error ? error : new Error(String(error))));
  expect(outcome, `${manifest.id}: Test must fail without credentials`).toBeInstanceOf(Error);
  if (outcome instanceof Error) expect(outcome.message.trim()).not.toBe("");
}
