import type { Database, SqlRow } from "@/modules/shared/infra/persistence/model/database";
import type { StylePreset } from "@/modules/persona/domain/entity/style-preset";
import type { StylePresetRepo } from "@/modules/persona/domain/port/style-preset-repo";

export class StylePresetRepoImpl implements StylePresetRepo {
  constructor(private db: Database) {}
  async list(): Promise<StylePreset[]> {
    return (await this.db.all("SELECT * FROM style_presets ORDER BY created_at, id")).map(toPreset);
  }
  async find(id: string): Promise<StylePreset | null> {
    const row: SqlRow | undefined = await this.db.get("SELECT * FROM style_presets WHERE id = ?", id);
    return row ? toPreset(row) : null;
  }
  async save(preset: StylePreset): Promise<void> {
    await this.db.run(
      `INSERT OR REPLACE INTO style_presets (id, name, emoji, mood, wardrobe, setting, camera, created_at)
      VALUES (?,?,?,?,?,?,?,?)`,
      preset.id,
      preset.name,
      preset.emoji,
      preset.mood,
      preset.wardrobe,
      preset.setting,
      preset.camera,
      preset.createdAt,
    );
  }
  async remove(id: string): Promise<void> {
    await this.db.run("DELETE FROM style_presets WHERE id = ?", id);
  }
}

const text: (value: SqlRow[string] | undefined) => string = (value: SqlRow[string] | undefined) =>
  typeof value === "string" ? value : "";

const toPreset: (row: SqlRow) => StylePreset = (row: SqlRow): StylePreset => ({
  id: row.id as string,
  name: text(row.name),
  emoji: text(row.emoji),
  mood: text(row.mood),
  wardrobe: text(row.wardrobe),
  setting: text(row.setting),
  camera: text(row.camera),
  createdAt: row.created_at as number,
});
