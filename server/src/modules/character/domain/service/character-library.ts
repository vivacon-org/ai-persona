import type { Clock } from "@/modules/shared/domain/port/clock";
import type { MediaStore } from "@/modules/shared/domain/port/media-store";
import { DomainError } from "@/modules/shared/domain/valueobject/domain-error";
import { MAX_UPLOAD_BYTES, contentTypeOf, isVideoFile } from "@/modules/shared/domain/valueobject/media-item";
import type { CharacterMedia } from "@/modules/character/domain/entity/character-media";
import type { StylePreset } from "@/modules/character/domain/entity/style-preset";
import type { CharacterMediaRepo } from "@/modules/character/domain/port/character-media-repo";
import type { CharacterRefStore } from "@/modules/character/domain/port/character-ref-store";
import type { StylePresetRepo } from "@/modules/character/domain/port/style-preset-repo";
import type { ReferenceImage } from "@/modules/character/domain/valueobject/image-gen";
import { CHARACTER_LIMITS } from "@/modules/character/domain/valueobject/character-limits";
import { STARTER_PRESETS } from "@/modules/character/domain/valueobject/starter-presets";
import type { StylePresetInput } from "@/modules/character/domain/valueobject/style-preset-input";

/** Images only: the gallery is what the image model sees of her, and a video cannot be a reference. */
const EXTENSIONS: readonly string[] = ["png", "jpg", "jpeg", "webp"];

/** Persona tab: the gallery that illustrates the character (some images pinned as identity references) and the style presets. */
export class CharacterLibraryService {
  constructor(
    private characterMediaRepo: CharacterMediaRepo,
    private stylePresetRepo: StylePresetRepo,
    private mediaStore: MediaStore,
    private clock: Clock,
    private folderRefStore: CharacterRefStore | null = null,
  ) {}

  listMedia(): Promise<CharacterMedia[]> {
    return this.characterMediaRepo.list();
  }

  /** Saves one picture. The first images are pinned as references, until the image model's limit is reached. */
  async addMedia(
    bytes: Uint8Array,
    ext: string,
    opts: { width?: number; height?: number; note?: string } = {},
  ): Promise<CharacterMedia> {
    if (!EXTENSIONS.includes(ext)) throw new DomainError("The Persona gallery takes images only: PNG, JPG or WEBP");
    if (!bytes.length) throw new DomainError("No file in the upload");
    if (bytes.length > MAX_UPLOAD_BYTES)
      throw new DomainError(`The file is ${(bytes.length / 1024 / 1024).toFixed(1)} MB: 25 MB at most`);
    const all: CharacterMedia[] = await this.characterMediaRepo.list();
    if (all.length >= CHARACTER_LIMITS.media)
      throw new DomainError(`The gallery is full (${CHARACTER_LIMITS.media} files). Remove one first.`, "conflict");
    const id: string = crypto.randomUUID();
    const file: string = await this.mediaStore.put(`persona/${id}.${ext === "jpeg" ? "jpg" : ext}`, bytes);
    const video: boolean = isVideoFile(file);
    const media: CharacterMedia = {
      id,
      kind: video ? "video" : "image",
      file,
      note: (opts.note ?? "").trim().slice(0, CHARACTER_LIMITS.note),
      reference: !video && all.filter((item) => item.reference).length < CHARACTER_LIMITS.references,
      width: opts.width ?? null,
      height: opts.height ?? null,
      bytes: bytes.length,
      createdAt: this.clock.now(),
    };
    await this.characterMediaRepo.save(media);
    return media;
  }

  /** Edit the note, or pin / unpin an image as an identity reference. */
  async updateMedia(id: string, patch: { note?: string; reference?: boolean }): Promise<CharacterMedia> {
    const media: CharacterMedia = await this.requireMedia(id);
    let reference: boolean = media.reference;
    if (patch.reference !== undefined && patch.reference !== media.reference) {
      if (patch.reference) {
        if (media.kind !== "image") throw new DomainError("Only images can be used as references");
        const pinned: number = (await this.characterMediaRepo.list()).filter((item) => item.reference).length;
        if (pinned >= CHARACTER_LIMITS.references)
          throw new DomainError(
            `The image model takes ${CHARACTER_LIMITS.references} reference images at most. Unpin one first.`,
            "conflict",
          );
      }
      reference = patch.reference;
    }
    const updated: CharacterMedia = {
      ...media,
      reference,
      note: patch.note !== undefined ? patch.note.trim().slice(0, CHARACTER_LIMITS.note) : media.note,
    };
    await this.characterMediaRepo.save(updated);
    return updated;
  }

  async removeMedia(id: string): Promise<void> {
    const media: CharacterMedia = await this.requireMedia(id);
    await this.mediaStore.remove(media.file);
    await this.characterMediaRepo.remove(id);
  }

  /** How many reference images a generation would get now. */
  async referenceCount(): Promise<number> {
    const pinned: number = (await this.characterMediaRepo.list()).filter((item) => item.reference).length;
    if (pinned > 0 || !this.folderRefStore) return Math.min(pinned, CHARACTER_LIMITS.references);
    return (await this.folderRefStore.list(CHARACTER_LIMITS.references)).length;
  }

  /** The pinned images, oldest first. With none pinned, the local reference folder (when there is one). */
  async references(): Promise<ReferenceImage[]> {
    const pinned: CharacterMedia[] = (await this.characterMediaRepo.list())
      .filter((item) => item.reference && item.kind === "image")
      .slice(0, CHARACTER_LIMITS.references);
    const read: (ReferenceImage | null)[] = await Promise.all(
      pinned.map(async (item) => {
        try {
          const bytes: Uint8Array = await this.mediaStore.read(item.file);
          return bytes.length
            ? { bytes, mimeType: contentTypeOf(item.file), name: item.file.split("/").pop() ?? item.id }
            : null;
        } catch {
          return null; // the file is gone: generate with the others
        }
      }),
    );
    const found: ReferenceImage[] = read.filter((item): item is ReferenceImage => item !== null);
    if (found.length || !this.folderRefStore) return found;
    return this.folderRefStore.list(CHARACTER_LIMITS.references);
  }

  listPresets(): Promise<StylePreset[]> {
    return this.stylePresetRepo.list();
  }

  /** A new persona's starting presets (only when it has none). */
  async seedStarterPresets(): Promise<void> {
    if ((await this.stylePresetRepo.list()).length) return;
    for (const preset of STARTER_PRESETS) await this.stylePresetRepo.save(preset);
  }

  findPreset(id: string): Promise<StylePreset | null> {
    return this.stylePresetRepo.find(id);
  }

  /** Creates a preset, or updates the one with this id. */
  async savePreset(input: StylePresetInput, id?: string): Promise<StylePreset> {
    const existing: StylePreset | null = id ? await this.stylePresetRepo.find(id) : null;
    if (id && !existing) throw new DomainError("Preset not found", "not_found");
    const field: (value: string | undefined, before: string) => string = (value: string | undefined, before: string) =>
      value === undefined ? before : value.trim().slice(0, CHARACTER_LIMITS.presetField);
    const name: string = (input.name ?? existing?.name ?? "").trim().slice(0, CHARACTER_LIMITS.presetName);
    if (!name) throw new DomainError("Give the preset a name");
    const all: StylePreset[] = await this.stylePresetRepo.list();
    if (!existing && all.length >= CHARACTER_LIMITS.presets)
      throw new DomainError(`${CHARACTER_LIMITS.presets} presets at most. Remove one first.`, "conflict");
    if (all.some((other) => other.id !== existing?.id && other.name.toLowerCase() === name.toLowerCase()))
      throw new DomainError(`A preset named "${name}" already exists`, "conflict");
    const preset: StylePreset = {
      id: existing?.id ?? crypto.randomUUID(),
      name,
      emoji: input.emoji === undefined ? (existing?.emoji ?? "") : [...input.emoji.trim()].slice(0, 4).join(""),
      mood: field(input.mood, existing?.mood ?? ""),
      wardrobe: field(input.wardrobe, existing?.wardrobe ?? ""),
      setting: field(input.setting, existing?.setting ?? ""),
      camera: field(input.camera, existing?.camera ?? ""),
      createdAt: existing?.createdAt ?? this.clock.now(),
    };
    await this.stylePresetRepo.save(preset);
    return preset;
  }

  async removePreset(id: string): Promise<void> {
    await this.stylePresetRepo.remove(id);
  }

  private async requireMedia(id: string): Promise<CharacterMedia> {
    const media: CharacterMedia | null = await this.characterMediaRepo.find(id);
    if (!media) throw new DomainError("File not found", "not_found");
    return media;
  }
}
