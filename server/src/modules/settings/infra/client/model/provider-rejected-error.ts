/** The provider answered with an error status (e.g. a revoked or expired grant), as opposed to a network failure. */
export class ProviderRejectedError extends Error {
  constructor(readonly status: number) {
    super("Provider rejected the request.");
  }
}
