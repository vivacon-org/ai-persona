/** The address with the user's time zone; the server uses it until they save the settings. */
export function withZone(path: string): string {
  return `${path}?zone=${encodeURIComponent(browserZone())}`;
}

export function browserZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
}
