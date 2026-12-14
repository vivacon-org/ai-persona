import type { ChildProcess } from "node:child_process";

export interface AcpSessionHandle {
  session: Record<string, unknown>;
  info: Record<string, unknown>;
  geminiDir: string | null;
  call: (method: string, params: Record<string, unknown>, onUpdate?: (update: Record<string, unknown>) => void, timeoutMs?: number | null) => Promise<Record<string, unknown>>;
  setPermission: (handler: ((request: Record<string, unknown>) => string | null) | null) => void;
  close: (outcome?: "output-saved") => Promise<void>;
  proc: ChildProcess;
}
