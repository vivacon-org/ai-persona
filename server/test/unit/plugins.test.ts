import { describe, expect, it } from "vitest";
import { buildIntegrations, type Integrations } from "@/app/integrations";
import type { ImageGenerator } from "@/modules/persona";
import type { SettingsRepo } from "@/modules/shared/domain/port/settings-repo";
import type { LinkedAccounts } from "@/plugins/model/linked-accounts";
import { PLUGINS, pluginKeyDefs } from "@/plugins/registry";
import { templatePlugin } from "@/plugins/template/template-plugin";
import { emptyPluginContext, expectPluginContract } from "../support/plugin-contract";

const noLinks: LinkedAccounts = {
  linked: async () => false,
  token: async () => null,
  canReadVideos: async () => false,
  videoAccess: async () => null,
};

function memorySettings(): SettingsRepo {
  const values: Map<string, string> = new Map();
  return {
    get: async (key) => values.get(key) ?? null,
    set: async (key, value) => void values.set(key, value),
    delete: async (key) => void values.delete(key),
    list: async (prefix) => Object.fromEntries([...values].filter(([key]) => key.startsWith(prefix))),
  };
}

function integrations(keys: Record<string, string>, disabled: string[] = []): Integrations {
  const { tenantId, config, quotaLimiter, clock } = emptyPluginContext();
  return buildIntegrations({
    keys,
    disabled: new Set(disabled),
    linkedAccounts: noLinks,
    serverImageGenerator: null,
    settingsRepo: memorySettings(),
    context: { tenantId, config, quotaLimiter, clock },
  });
}

describe("plugins", () => {
  it.each([...PLUGINS, templatePlugin].map((plugin) => [plugin.manifest.id, plugin] as const))(
    "%s keeps the plugin contract",
    async (_id, plugin) => {
      await expectPluginContract(plugin);
    },
  );

  it("registry: ids, key names and OAuth providers are unique; key defs come from the manifests", () => {
    const ids: string[] = PLUGINS.map((plugin) => plugin.manifest.id);
    expect(new Set(ids).size).toBe(ids.length);
    const names: string[] = pluginKeyDefs().map((def) => def.name);
    expect(new Set(names).size).toBe(names.length);
    const providers: string[] = PLUGINS.flatMap((plugin) =>
      plugin.manifest.oauth ? [plugin.manifest.oauth.provider] : [],
    );
    expect(new Set(providers).size).toBe(providers.length);
    expect(pluginKeyDefs()).toContainEqual({
      name: "GEMINI_API_KEY",
      label: "Gemini API key",
      secret: true,
      group: "gemini",
    });
  });

  it("a plugin that is on gets its own keys only; one that is off gets none and its Test says so", async () => {
    const on: Integrations = integrations({ GEMINI_API_KEY: "g-key", META_ACCESS_TOKEN: "m", META_IG_USER_ID: "1" });
    expect(on.clients.geminiClient.configured).toBe(true);
    expect(on.clients.metaClient.configured).toBe(true);
    expect(on.clients.imageGenerator).toBeNull();
    expect(on.enabled("gemini")).toBe(true);

    const off: Integrations = integrations({ GEMINI_API_KEY: "g-key", META_ACCESS_TOKEN: "m", META_IG_USER_ID: "1" }, [
      "gemini",
    ]);
    expect(off.enabled("gemini")).toBe(false);
    expect(off.clients.geminiClient.configured).toBe(false);
    expect(off.clients.metaClient.configured).toBe(true);
    expect(await off.test("gemini")).toEqual({ ok: false, message: "This integration is turned off." });
    expect(await off.test("nope")).toEqual({ ok: false, message: "Unknown integration" });
    expect(await on.test("cloudflare")).toEqual({ ok: false, message: "Set the Cloudflare account ID and API token" });
  });

  it("Cloudflare: the customer's own account, else the operator's binding, never when off", () => {
    const binding: ImageGenerator = {
      generate: async () => ({ bytes: new Uint8Array(), mimeType: "image/png", width: 1, height: 1 }),
    };
    const { tenantId, config, quotaLimiter, clock } = emptyPluginContext();
    const build = (disabled: string[]): Integrations =>
      buildIntegrations({
        keys: {},
        disabled: new Set(disabled),
        linkedAccounts: noLinks,
        serverImageGenerator: binding,
        settingsRepo: memorySettings(),
        context: { tenantId, config, quotaLimiter, clock },
      });
    expect(build([]).clients.imageGenerator).toBe(binding);
    expect(build(["cloudflare"]).clients.imageGenerator).toBeNull();
    expect(
      integrations({ CLOUDFLARE_ACCOUNT_ID: "a", CLOUDFLARE_API_TOKEN: "t" }).clients.imageGenerator,
    ).not.toBeNull();
  });
});
