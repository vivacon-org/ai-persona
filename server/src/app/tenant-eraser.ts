import type { MediaFolderStore } from "@/modules/shared/domain/port/media-folder-store";
import { MEDIA_FOLDERS } from "@/modules/shared/domain/valueobject/media-folders";
import type { Database } from "@/modules/shared/infra/persistence/model/database";

/** Every table with rows of one tenant (personas.test.ts compares this list with the database). */
export const TENANT_TABLES: readonly string[] = [
  "api_calls",
  "hashtag_quota",
  "inbox_items",
  "logs",
  "persona_media",
  "settings",
  "social_post_metrics",
  "social_posts",
  "studio_idea_assets",
  "studio_idea_slides",
  "studio_ideas",
  "studio_publication_assets",
  "studio_publication_targets",
  "studio_publications",
  "style_presets",
  "tenant_feature_providers",
  "tenant_integrations",
  "tenant_keys",
  "trend_post_snapshots",
  "trend_posts",
  "trend_source_stats",
  "trend_sources",
  "webhook_accounts",
];

/** Ids made by the app. The owner tenant is not one: its files are not in a folder of its own. */
const OWN_FOLDER: RegExp = /^t_[\w-]+$/;

/** Deletes all data and files of a tenant. Can run again: what is already gone is no error. */
export class TenantEraser {
  constructor(
    private database: Database,
    private media: MediaFolderStore,
  ) {}

  async erase(tenantId: string): Promise<void> {
    if (!OWN_FOLDER.test(tenantId)) throw new Error("This tenant cannot be erased");
    await this.database.batch(
      TENANT_TABLES.map((table) => ({ sql: `DELETE FROM ${table} WHERE tenant_id = ?`, params: [tenantId] })),
    );
    for (const folder of MEDIA_FOLDERS) await this.media.removeFolder(`${folder}/${tenantId}`);
  }
}
