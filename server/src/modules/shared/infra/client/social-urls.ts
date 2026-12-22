/** Where a provider sends the user back after consent: register it in the provider's console. */
export function socialCallbackPath(provider: string): string {
  return `/api/connections/${provider}/callback`;
}
