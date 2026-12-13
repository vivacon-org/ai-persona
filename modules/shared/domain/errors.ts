export class DomainError extends Error {
  constructor(message: string, readonly code: "not_found" | "invalid" | "conflict" | "unavailable" = "invalid") {
    super(message);
  }
}

/** Gemini (or another provider) has no quota left for now; the work stays for later. */
export class QuotaExhausted extends Error {}
