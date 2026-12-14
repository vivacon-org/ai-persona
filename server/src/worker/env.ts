import type { D1Database } from "../modules/shared/infra/persistence/model/d1-database";
import type { QueueJob } from "./queue-job";
import type { MediaBindings } from "./runtime";

export type Env = MediaBindings & {
  DB: D1Database;
  FETCH_QUEUE: { sendBatch(messages: { body: QueueJob }[]): Promise<void> };
  ASSETS: { fetch(request: Request): Promise<Response> };
  [key: string]:
    | string
    | D1Database
    | { sendBatch(messages: { body: QueueJob }[]): Promise<void> }
    | { fetch(request: Request): Promise<Response> }
    | MediaBindings[keyof MediaBindings];
};
