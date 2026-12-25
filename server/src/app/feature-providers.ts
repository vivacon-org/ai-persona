import type { FeatureChoices } from "@/modules/accounts";
import { DomainError } from "@/modules/shared/domain/valueobject/domain-error";
import type { PluginAdapters } from "@/plugins/model/plugin-adapters";
import type { PluginCapability } from "@/plugins/model/plugin-capability";
import { FEATURES } from "./feature-catalog";
import type { FeatureView } from "./feature-view";
import type { PluginEntry } from "./plugin-entry";

type Network = { platform: string; name: string; ready(): Promise<boolean> };
type NetworkAdapter = "publishers" | "analytics" | "insights" | "inbox";
type SingleAdapter = "textAi" | "imageAi" | "videoAi" | "trends";

const NETWORKS: Partial<Record<PluginCapability, NetworkAdapter>> = {
  publish: "publishers",
  analytics: "analytics",
  inbox: "inbox",
};

/** Decides which connected provider serves each part of the app, following the customer's choice. */
export class FeatureProviders {
  constructor(
    private entries: readonly PluginEntry[],
    private choices: FeatureChoices,
  ) {}

  /** The one provider doing this work now; throws a message that says what to connect or choose. */
  async one<K extends SingleAdapter>(feature: PluginCapability, key: K): Promise<NonNullable<PluginAdapters[K]>> {
    const { entry, message } = await this.pick(feature);
    const adapter: PluginAdapters[K] | undefined = entry?.instance.adapters[key];
    if (!adapter) throw new DomainError(message, "unavailable");
    return adapter;
  }

  async available(feature: PluginCapability): Promise<boolean> {
    return (await this.pick(feature)).entry !== null;
  }

  /** The networks of every provider the customer uses for this work, connected or not. */
  many<K extends NetworkAdapter>(feature: PluginCapability, key: K): NonNullable<PluginAdapters[K]>[number][] {
    return this.offering(feature)
      .filter((entry) => entry.enabled && this.includes(feature, entry))
      .flatMap((entry): readonly NonNullable<PluginAdapters[K]>[number][] => entry.instance.adapters[key] ?? []);
  }

  async views(): Promise<FeatureView[]> {
    const connected: ReadonlySet<PluginEntry> = await this.connected(this.entries);
    return Promise.all(
      FEATURES.map(async ({ id, mode, optional = false }) => {
        const offering: PluginEntry[] = this.offering(id);
        const usable: PluginEntry[] = offering.filter((entry) => connected.has(entry));
        const chosenId: string | null = this.chosen(id);
        const used = (entry: PluginEntry): boolean => {
          if (mode === "many") return this.includes(id, entry);
          return chosenId ? entry.plugin.manifest.id === chosenId : entry === usable[0];
        };
        const adapter: NetworkAdapter | undefined = NETWORKS[id];
        const networks: readonly Network[] = adapter ? this.many(id, adapter) : [];
        return {
          id,
          mode,
          optional,
          state: usable.some(used) ? "ready" : usable.length ? "choice_unavailable" : "not_connected",
          chosen: mode === "one" ? chosenId !== null : offering.some((entry) => !this.includes(id, entry)),
          providers: offering.map((entry) => ({
            id: entry.plugin.manifest.id,
            name: entry.plugin.manifest.name,
            enabled: entry.enabled,
            connected: connected.has(entry),
            used: used(entry),
          })),
          networks: await Promise.all(
            networks.map(async (network) => ({
              id: network.platform,
              name: network.name,
              connected: await network.ready().catch(() => false),
            })),
          ),
        } satisfies FeatureView;
      }),
    );
  }

  private async pick(feature: PluginCapability): Promise<{ entry: PluginEntry | null; message: string }> {
    const offering: PluginEntry[] = this.offering(feature);
    const connected: ReadonlySet<PluginEntry> = await this.connected(offering);
    const chosenId: string | null = this.chosen(feature);
    if (!chosenId) {
      const names: string = offering.map((entry) => entry.plugin.manifest.name).join(", ");
      return {
        entry: offering.find((entry) => connected.has(entry)) ?? null,
        message: `Connect a provider in Settings → Connections to use this: ${names}.`,
      };
    }
    const entry: PluginEntry | undefined = offering.find((candidate) => candidate.plugin.manifest.id === chosenId);
    return {
      entry: entry && connected.has(entry) ? entry : null,
      message: `${entry?.plugin.manifest.name ?? chosenId} is chosen for this but is not connected. Connect it, or choose another provider in Settings → Connections.`,
    };
  }

  private offering(feature: PluginCapability): PluginEntry[] {
    return this.entries.filter((entry) => entry.plugin.manifest.capabilities.includes(feature));
  }

  private async connected(entries: readonly PluginEntry[]): Promise<ReadonlySet<PluginEntry>> {
    const answers: boolean[] = await Promise.all(
      entries.map((entry) => (entry.enabled ? entry.instance.connected().catch(() => false) : false)),
    );
    return new Set(entries.filter((_entry, index) => answers[index]));
  }

  /** The saved pick for a "one" feature; a plugin that no longer exists does not count. */
  private chosen(feature: PluginCapability): string | null {
    const picked: string | undefined = Object.entries(this.choices[feature] ?? {}).find(([, used]) => used)?.[0];
    return this.offering(feature).find((entry) => entry.plugin.manifest.id === picked)?.plugin.manifest.id ?? null;
  }

  /** "many": used unless left out, so a provider connected later takes part without a visit to Settings. */
  private includes(feature: PluginCapability, entry: PluginEntry): boolean {
    return this.choices[feature]?.[entry.plugin.manifest.id] !== false;
  }
}
