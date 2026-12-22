import { MetaError } from "./meta-error";

/** Holds Meta Graph API credentials (access token and Instagram user ID). */
export class MetaAccess {
  constructor(
    private token: string,
    readonly igUserId: string,
  ) {}

  get hasToken(): boolean {
    return Boolean(this.token);
  }

  get configured(): boolean {
    return Boolean(this.token && this.igUserId);
  }

  get(override?: string): string {
    const resolved: string = override ?? this.token;
    if (!resolved) throw new MetaError("No token set");
    return resolved;
  }
}
