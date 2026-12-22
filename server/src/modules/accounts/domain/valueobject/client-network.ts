/**
 * What attempts are counted by for an address: the address itself, or its /64 for IPv6 (one customer has a whole /64, so
 * counting single addresses would stop nobody). Null for this computer and for text that is no address.
 */
export function clientNetwork(address: string | null): string | null {
  const ip: string =
    (address ?? "")
      .trim()
      .toLowerCase()
      .replace(/^\[|\]$/g, "")
      .split("%")[0] ?? "";
  const v4: string | undefined = /^(?:::ffff:)?(\d{1,3}(?:\.\d{1,3}){3})$/.exec(ip)?.[1];
  if (v4) return v4.startsWith("127.") ? null : v4;
  if (!/^[0-9a-f:]+$/.test(ip) || !ip.includes(":") || ip === "::1") return null;
  const [head = "", tail] = ip.split("::");
  const left: string[] = head ? head.split(":") : [];
  const right: string[] = tail ? tail.split(":") : [];
  const zeros: string[] =
    tail === undefined ? [] : Array<string>(Math.max(0, 8 - left.length - right.length)).fill("0");
  const groups: string[] = [...left, ...zeros, ...right].map((group) => group.replace(/^0+(?=.)/, ""));
  return groups.length === 8 ? `${groups.slice(0, 4).join(":")}::/64` : null;
}
