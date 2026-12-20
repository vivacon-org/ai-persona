import type { Publication } from "@/modules/publishing/domain/entity/publication";

export interface PublicationRepo {
  find(id: string): Promise<Publication | null>;
  list(): Promise<Publication[]>;
  save(p: Publication): Promise<void>;
  saveIfUnchanged(previous: Publication, next: Publication): Promise<boolean>;
  remove(id: string): Promise<void>;
}
