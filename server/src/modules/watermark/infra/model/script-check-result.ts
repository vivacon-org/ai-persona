export interface ScriptCheckResult {
  code: number | null;
  status: string;
  message: string;
  details?: Record<string, unknown>;
}
