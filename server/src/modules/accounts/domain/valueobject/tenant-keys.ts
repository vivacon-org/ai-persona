/** A tenant's decrypted API keys by name (missing: not set). Only server code holds these. */
export type TenantKeys = Partial<Record<string, string>>;
