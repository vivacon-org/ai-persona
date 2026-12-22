/** A third-party service refused or failed a call. The message is written for the user. */
export class ProviderError extends Error {
  constructor(
    message: string,
    /** Said before the message where the reader may not know which service failed. */
    readonly service: string = "",
  ) {
    super(message);
  }
}
