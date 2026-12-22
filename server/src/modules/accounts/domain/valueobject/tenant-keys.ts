import type { TenantKeyName } from "./tenant-key-def";

/** A tenant's decrypted API keys (missing: not set). Only server code holds these. */
export type TenantKeys = Partial<Record<TenantKeyName, string>>;
