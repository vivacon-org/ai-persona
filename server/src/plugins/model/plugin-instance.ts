import type { ServiceUsage } from "@/modules/shared/domain/valueobject/service-usage";
import type { PluginAdapters } from "./plugin-adapters";

/** One persona's live plugin, built from its credentials. */
export type PluginInstance = {
  /** Whether the persona connected it: keys saved or an account linked (no call to the service). */
  connected(): Promise<boolean>;
  /** The Test button: a free call that shows whether the credentials work. Throws with a readable message if not. */
  test(): Promise<string>;
  adapters: PluginAdapters;
  /** How much of the service's limits is used, for the sidebar and Settings. */
  usage?(): Promise<ServiceUsage>;
  /** Picks up what another copy of the app learned (e.g. a rate-limit pause). force: even when read just now. */
  sync?(force: boolean): Promise<void>;
};
