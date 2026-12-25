/** A job as the bridge on the user's computer reports it. */
export type BridgeJob = {
  id: string;
  status: string;
  error: string | null;
  output: { mimeType: string; width: number | null; height: number | null } | null;
};
