import { ProviderError } from "./provider-error";

/**
 * A change was sent to a service, and no clear answer came back: it may have worked. Sending it again could do it twice
 * (a second post, a second reply), so only somebody who looked may do that.
 */
export class UnansweredError extends ProviderError {
  constructor(
    service: string,
    /** What the service did say, for example with a server error. */
    readonly detail: string = "",
  ) {
    super("No clear answer came back. Check there before you try again.", service);
  }
}
