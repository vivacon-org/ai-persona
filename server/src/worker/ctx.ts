export interface Ctx {
  waitUntil(promise: Promise<void>): void;
}
