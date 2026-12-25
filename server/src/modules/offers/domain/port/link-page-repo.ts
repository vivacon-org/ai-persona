import type { LinkPage } from "@/modules/offers/domain/entity/link-page";

export interface LinkPageRepo {
  find(): Promise<LinkPage | null>;
  /** False when another persona has the handle. */
  save(page: LinkPage, now: number): Promise<boolean>;
}
