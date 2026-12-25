import { describe, expect, it } from "vitest";
import type { FeatureView } from "@/app/feature-view";
import { buildIntegrations, type Integrations, type IntegrationsInput } from "@/app/integrations";
import type { SettingsRepo } from "@/modules/shared/domain/port/settings-repo";
import type { TextAi } from "@/modules/shared/domain/port/text-ai";
import type { CloudflareAiBinding } from "@/modules/shared/infra/client/model/cloudflare-ai-binding";
import type { Plugin } from "@/plugins/plugin";
import { PLUGINS, pluginKeyDefs } from "@/plugins/registry";
import { templatePlugin } from "@/plugins/template/template-plugin";
import { fakePlugin } from "../support/fake-plugin";
import { FakeFeed, FakePublisher } from "../support/helpers";
import { emptyPluginContext, expectPluginContract } from "../support/plugin-contract";

function memorySettings(): SettingsRepo {
  const values: Map<string, string> = new Map();
  return {
    get: async (key) => values.get(key) ?? null,
    set: async (key, value) => void values.set(key, value),
    delete: async (key) => void values.delete(key),
    list: async (prefix) => Object.fromEntries([...values].filter(([key]) => key.startsWith(prefix))),
  };
}

function integrations(
  over: Partial<IntegrationsInput> = {},
  aiBinding: CloudflareAiBinding | null = null,
): Integrations {
  const { personaId, config, quotaLimiter, hashtagCache, browserJobs, clock } = emptyPluginContext();
  return buildIntegrations({
    plugins: PLUGINS,
    keys: {},
    disabled: new Set(),
    choices: {},
    linkedAccounts: { linked: async () => false, scope: async () => null, token: async () => null },
    settingsRepo: memorySettings(),
    context: { personaId, config, quotaLimiter, hashtagCache, aiBinding, browserJobs, clock },
    ...over,
  });
}

async function feature(from: Integrations, id: string): Promise<FeatureView> {
  const view: FeatureView | undefined = (await from.features()).find((candidate) => candidate.id === id);
  if (!view) throw new Error(`No feature ${id}`);
  return view;
}

const connectedIds = async (from: Integrations): Promise<string[]> =>
  (await from.services()).filter((service) => service.connected).map((service) => service.id);

const ask: Parameters<TextAi["json"]>[0] = {
  system: "",
  text: "",
  images: [],
  schema: { type: "STRING" },
  temperature: 0,
};
const textAi = (answer: string): TextAi => ({
  listModels: async () => [answer],
  json: <T>() => Promise.resolve(answer as T),
});

describe("plugins", () => {
  it.each([...PLUGINS, templatePlugin].map((plugin) => [plugin.manifest.id, plugin] as const))(
    "%s keeps the plugin contract",
    async (_id, plugin) => {
      await expectPluginContract(plugin);
    },
  );

  it("registry: ids and key names are unique; key defs come from the manifests", () => {
    const ids: string[] = PLUGINS.map((plugin) => plugin.manifest.id);
    expect(new Set(ids).size).toBe(ids.length);
    const names: string[] = pluginKeyDefs().map((def) => def.name);
    expect(new Set(names).size).toBe(names.length);
    expect(pluginKeyDefs()).toContainEqual({
      name: "GEMINI_API_KEY",
      label: "Gemini API key",
      secret: true,
      group: "gemini",
      shared: true,
    });
  });

  it("a plugin that is on gets its own keys only; one that is off gets none and its Test says so", async () => {
    const keys = { GEMINI_API_KEY: "g-key", META_ACCESS_TOKEN: "m", META_IG_USER_ID: "1" };
    const on: Integrations = integrations({ keys });
    expect(await connectedIds(on)).toEqual(["meta", "gemini"]);
    expect(on.enabled("gemini")).toBe(true);

    const off: Integrations = integrations({ keys, disabled: new Set(["gemini"]) });
    expect(off.enabled("gemini")).toBe(false);
    expect(await connectedIds(off)).toEqual(["meta"]);
    expect(await off.test("gemini")).toEqual({ ok: false, message: "This integration is turned off." });
    expect(await off.test("nope")).toEqual({ ok: false, message: "Unknown integration" });
    expect(await on.test("cloudflare")).toEqual({ ok: false, message: "Set the Cloudflare account ID and API token" });
  });

  it("Cloudflare: the customer's own account, else the operator's binding, never when off", async () => {
    const binding = { run: async () => ({ image: "" }) } as unknown as CloudflareAiBinding;
    expect((await feature(integrations(), "image-ai")).state).toBe("not_connected");
    expect((await feature(integrations({}, binding), "image-ai")).state).toBe("ready");
    expect((await feature(integrations({ disabled: new Set(["cloudflare"]) }, binding), "image-ai")).state).toBe(
      "not_connected",
    );
    const keys = { CLOUDFLARE_ACCOUNT_ID: "a", CLOUDFLARE_API_TOKEN: "t" };
    expect((await feature(integrations({ keys }), "image-ai")).state).toBe("ready");
  });

  it("a Gemini key for texts never starts paid pictures while Cloudflare already makes them", async () => {
    const keys = { CLOUDFLARE_ACCOUNT_ID: "a", CLOUDFLARE_API_TOKEN: "t", GEMINI_API_KEY: "g" };
    const used = (await feature(integrations({ keys }), "image-ai")).providers.filter((provider) => provider.used);
    expect(used.map((provider) => provider.id)).toEqual(["cloudflare"]);
  });
});

describe("choosing providers", () => {
  const plugins: Plugin[] = [
    fakePlugin("alpha", ["text-ai"], { textAi: textAi("alpha") }),
    fakePlugin("beta", ["text-ai"], { textAi: textAi("beta") }),
    fakePlugin("gamma", ["publish"], { publishers: [new FakePublisher("gamma")] }, true),
    fakePlugin("delta", ["publish"], { publishers: [new FakePublisher("delta")] }, true),
    fakePlugin("feed", ["trends"], { trends: new FakeFeed() }),
  ];
  const both = { ALPHA_API_KEY: "a", BETA_API_KEY: "b" };

  it("none connected: refuses and names what to connect", async () => {
    const none: Integrations = integrations({ plugins });
    expect((await feature(none, "text-ai")).state).toBe("not_connected");
    await expect(none.adapters.textAi.json(ask)).rejects.toThrow(/Connect a provider .*Alpha, Beta/);
    expect(await none.adapters.trendFeed.ready()).toBe(false);
    // No plugin at all offers it: still an answer, not a crash.
    expect((await feature(none, "image-ai")).providers).toEqual([]);
    expect(await none.adapters.imageGenerator.ready?.()).toBe(false);
  });

  it("no choice: the first connected one, whichever that is", async () => {
    expect(await integrations({ plugins, keys: both }).adapters.textAi.json(ask)).toBe("alpha");
    const onlyBeta: Integrations = integrations({ plugins, keys: { BETA_API_KEY: "b" } });
    expect(await onlyBeta.adapters.textAi.json(ask)).toBe("beta");
    expect(await feature(onlyBeta, "text-ai")).toMatchObject({ state: "ready", chosen: false });
  });

  it("the customer's choice wins, and is never swapped for another provider when it is not connected", async () => {
    const choices = { "text-ai": { beta: true } };
    expect(await integrations({ plugins, keys: both, choices }).adapters.textAi.json(ask)).toBe("beta");
    const lost: Integrations = integrations({ plugins, keys: { ALPHA_API_KEY: "a" }, choices });
    expect(await feature(lost, "text-ai")).toMatchObject({ state: "choice_unavailable", chosen: true });
    await expect(lost.adapters.textAi.json(ask)).rejects.toThrow(/Beta is chosen for this but is not connected/);
    // A choice for a plugin that was removed from the app does not lock the feature.
    const gone: Integrations = integrations({ plugins, keys: both, choices: { "text-ai": { removed: true } } });
    expect(await gone.adapters.textAi.json(ask)).toBe("alpha");
  });

  it("several at once: all are used except the ones left out", async () => {
    const networks = (from: Integrations): string[] => from.adapters.publishers.map((publisher) => publisher.platform);
    expect(networks(integrations({ plugins }))).toEqual(["gamma", "delta"]);
    const without: Integrations = integrations({ plugins, choices: { publish: { gamma: false } } });
    expect(networks(without)).toEqual(["delta"]);
    expect((await feature(without, "publish")).networks).toEqual([{ id: "delta", name: "Delta", connected: true }]);
  });
});
