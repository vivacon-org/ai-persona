import { expect } from "vitest";
import type { PluginContext } from "@/plugins/model/plugin-context";
import type { PluginInstance } from "@/plugins/model/plugin-instance";
import type { Plugin } from "@/plugins/plugin";
import { testConfig } from "./helpers";

/** A plugin context with no credentials and in-memory settings (no network, no database). */
export function emptyPluginContext(credentials: Record<string, string> = {}): PluginContext {
  const settings: Map<string, string> = new Map();
  return {
    tenantId: "contract",
    config: testConfig("/tmp/aip-plugin-contract"),
    credentials,
    linkedAccounts: null,
    settingsRepo: {
      get: async (key: string) => settings.get(key) ?? null,
      set: async (key: string, value: string) => void settings.set(key, value),
      delete: async (key: string) => void settings.delete(key),
      list: async (prefix: string) => Object.fromEntries([...settings].filter(([key]) => key.startsWith(prefix))),
    },
    quotaLimiter: {
      acquire: async () => undefined,
      usedToday: async () => 0,
      usedTodayAll: async () => ({}),
      prune: async () => undefined,
    },
    serverImageGenerator: null,
    clock: { now: () => 0 },
  };
}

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
  expect(manifest.credentials.length > 0 || manifest.oauth !== undefined, `${manifest.id}: needs keys or OAuth`).toBe(
    true,
  );
  const instance: PluginInstance = plugin.create(emptyPluginContext());
  const outcome: string | Error = await instance
    .test()
    .catch((error: unknown) => (error instanceof Error ? error : new Error(String(error))));
  expect(outcome, `${manifest.id}: Test must fail without credentials`).toBeInstanceOf(Error);
  if (outcome instanceof Error) expect(outcome.message.trim()).not.toBe("");
}
