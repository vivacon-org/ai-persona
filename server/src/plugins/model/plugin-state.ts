/** Small values a plugin keeps per persona (e.g. a usage reading). Each plugin only reaches its own. */
export interface PluginState {
  get(name: string): Promise<string | null>;
  set(name: string, value: string): Promise<void>;
}
