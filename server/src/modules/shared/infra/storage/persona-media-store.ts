import type { MediaStore } from "@/modules/shared/domain/port/media-store";
import { MEDIA_FOLDERS } from "@/modules/shared/domain/valueobject/media-folders";

/**
 * Persona ids made at sign-up start with "t_". Refused as the owner's second segment in any letter case: a
 * case-insensitive disk (macOS) treats T_x as t_x.
 */
const PERSONA_LIKE: RegExp = /^t_/i;

/**
 * One persona's view of the shared media store. The app's keys look like "results/<uuid>.jpg"; this persona's file is
 * stored at "results/<personaId>/<uuid>.jpg", so public URLs (/pub/results/...) and the KV/R2 layout stay the same
 * and one persona can never name another persona's file.
 *
 * The legacy owner persona (single-user data from before there were several) keeps its files where they always were
 * ("results/<uuid>.jpg"); it may not use a key whose second segment looks like a persona id.
 */
export class PersonaMediaStore implements MediaStore {
  constructor(
    private inner: MediaStore,
    private personaId: string,
    private legacy: boolean,
  ) {}

  /** The stored key for a key of this persona; throws for keys that could reach outside the persona's folders. */
  physical(key: string): string {
    const segments: string[] = key.split("/");
    if (
      segments.length < 2 ||
      segments.some((segment) => !segment || segment === "." || segment === "..") ||
      /[\\\x00-\x1f\x7f%]/.test(key)
    )
      throw new Error("Bad file key");
    if (this.legacy) {
      if (PERSONA_LIKE.test(segments[1] ?? "")) throw new Error("Bad file key");
      return key;
    }
    return [segments[0], this.personaId, ...segments.slice(1)].join("/");
  }

  async put(key: string, bytes: Uint8Array): Promise<string> {
    if (!MEDIA_FOLDERS.some((folder) => key.startsWith(`${folder}/`)))
      throw new Error("Unknown media folder: add it to MEDIA_FOLDERS, so it is deleted with the persona");
    await this.inner.put(this.physical(key), bytes);
    return key;
  }
  async read(key: string): Promise<Uint8Array> {
    return this.inner.read(this.physical(key));
  }
  fetchRemote(url: string, maxBytes?: number): Promise<Uint8Array> {
    return this.inner.fetchRemote(url, maxBytes);
  }
  publicUrl(key: string): string | null {
    return this.inner.publicUrl(this.physical(key));
  }
  async remove(key: string): Promise<void> {
    return this.inner.remove(this.physical(key));
  }
}
