export interface Ctx {
  waitUntil(p: Promise<void>): void;
}
