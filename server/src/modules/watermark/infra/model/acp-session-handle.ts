import type { JsonObject } from "../../../shared/domain/valueobject/json-value";
import type { ChildProcess } from "node:child_process";

export type AcpSessionHandle = {
  session: JsonObject;
  info: JsonObject;
  geminiDir: string | null;
  call: (
    method: string,
    params: JsonObject,
    onUpdate?: (update: JsonObject) => void,
    timeoutMs?: number | null,
  ) => Promise<JsonObject>;
  setPermission: (handler: ((request: JsonObject) => string | null) | null) => void;
  close: (outcome?: "output-saved") => Promise<void>;
  proc: ChildProcess;
};
