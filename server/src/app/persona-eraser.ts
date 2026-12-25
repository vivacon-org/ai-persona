import type { MediaFolderStore } from "@/modules/shared/domain/port/media-folder-store";
import { MEDIA_FOLDERS } from "@/modules/shared/domain/valueobject/media-folders";
import type { Database } from "@/modules/shared/infra/persistence/model/database";

/** Every table with rows of one persona (personas.test.ts compares this list with the database). */
export const PERSONA_TABLES: readonly string[] = [
  "api_calls",
  "autopilot_runs",
  "browser_jobs",
  "browser_links",
  "character_media",
  "hashtag_quota",
  "inbox_items",
  "link_pages",
  "logs",
  "media_files",
  "offer_earnings",
  "offer_stats",
  "offers",
  "persona_feature_providers",
  "persona_integrations",
  "persona_keys",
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
  "trend_post_snapshots",
  "trend_posts",
  "trend_source_stats",
  "trend_sources",
  "watermark_attempts",
  "watermark_items",
  "webhook_accounts",
];

/** Ids made by the app. The owner persona is not one: its files are not in a folder of its own. */
const OWN_FOLDER: RegExp = /^t_[\w-]+$/;

/** Deletes all data and files of a persona. Can run again: what is already gone is no error. */
export class PersonaEraser {
  constructor(
    private database: Database,
    private media: MediaFolderStore,
  ) {}

  async erase(personaId: string): Promise<void> {
    if (!OWN_FOLDER.test(personaId)) throw new Error("This persona cannot be erased");
    await this.database.batch(
      PERSONA_TABLES.map((table) => ({ sql: `DELETE FROM ${table} WHERE persona_id = ?`, params: [personaId] })),
    );
    for (const folder of MEDIA_FOLDERS) await this.media.removeFolder(`${folder}/${personaId}`);
  }
}
