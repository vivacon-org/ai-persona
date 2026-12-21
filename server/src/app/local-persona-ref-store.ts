import { existsSync, readdirSync, readFileSync } from "node:fs";
import { extname, join } from "node:path";
import type { PersonaRefStore, ReferenceImage } from "@/modules/persona";

const MIME_BY_EXT: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
};

/**
 * Local-only PersonaRefStore that reads up to `limit` reference images from a folder (PERSONA_REF_DIR).
 * Only used while no image is pinned in the Persona tab.
 */
export class LocalPersonaRefStore implements PersonaRefStore {
  constructor(private dir: string) {}

  async list(limit = 4): Promise<ReferenceImage[]> {
    if (!existsSync(this.dir)) return [];
    return readdirSync(this.dir)
      .filter((name) => Boolean(MIME_BY_EXT[extname(name).toLowerCase()]))
      .sort((a, b) => a.localeCompare(b))
      .slice(0, limit)
      .map((name) => ({
        bytes: new Uint8Array(readFileSync(join(this.dir, name))),
        mimeType: MIME_BY_EXT[extname(name).toLowerCase()] ?? "image/png",
        name,
      }));
  }
}
