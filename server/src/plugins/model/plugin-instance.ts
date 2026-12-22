import type { PluginAdapters } from "./plugin-adapters";

/** One tenant's live plugin, built from its credentials. */
export type PluginInstance = {
  /** The Test button: a free call that shows whether the credentials work. Throws with a readable message if not. */
  test(): Promise<string>;
  adapters: PluginAdapters;
};
