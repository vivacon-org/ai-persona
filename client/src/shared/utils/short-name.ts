/** "Name (what it covers)" as "Name", where there is little room. */
export function shortName(name: string): string {
  return name.replace(/\s*\(.*\)$/, "");
}
