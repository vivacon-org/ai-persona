import type { ServiceUsage } from "@/modules/shared/domain/valueobject/service-usage";
import type { PluginCategory } from "@/plugins/model/plugin-category";

/** One turned-on plugin's connection and usage, for the sidebar. */
export type ServiceView = {
  id: string;
  name: string;
  category: PluginCategory;
  connected: boolean;
  usage: ServiceUsage | null;
};
