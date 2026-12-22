import type { PluginInstance } from "@/plugins/model/plugin-instance";
import type { Plugin } from "@/plugins/plugin";

/** One plugin of one persona. A plugin that is off is built without credentials, so it cannot do anything. */
export type PluginEntry = { plugin: Plugin; enabled: boolean; instance: PluginInstance };
