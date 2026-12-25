/** A refusal with a message for the caller. */
export class BridgeError extends Error {
  readonly status: 400 | 404 | 409 | 429 | 503;

  constructor(status: 400 | 404 | 409 | 429 | 503, message: string) {
    super(message);
    this.status = status;
  }
}
