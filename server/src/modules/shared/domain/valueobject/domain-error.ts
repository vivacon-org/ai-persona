export class DomainError extends Error {
  constructor(
    message: string,
    readonly code: "not_found" | "invalid" | "conflict" | "unavailable" = "invalid",
  ) {
    super(message);
  }
}
