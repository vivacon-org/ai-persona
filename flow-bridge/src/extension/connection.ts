/** Where the extension gets its jobs: the address of the API of the app or of the local bridge, and the key for it. */
export type Connection = { url: string; key: string };

const LOCAL = ["127.0.0.1", "localhost"];

/** A code is the address and the key in one text: https://my-app.example/api/browser#bw_… */
export function parseCode(code: string): Connection {
  const wrong = new Error("This is not a connection code. Copy the whole code from the app.");
  const [address = "", key = ""] = code.trim().split("#");
  if (!URL.canParse(address) || !/^[\w-]{20,200}$/.test(key)) throw wrong;
  const { protocol, hostname, username, origin, pathname } = new URL(address);
  if (username) throw wrong;
  // The key and the results go there: never unencrypted over a network.
  if (protocol !== "https:" && !(protocol === "http:" && LOCAL.includes(hostname)))
    throw new Error("The address of the app must start with https://");
  return { url: origin + pathname.replace(/\/+$/, ""), key };
}

/** What the user has to allow for this address; none on this computer, which the manifest has. */
export function originsFor({ url }: Connection): string[] {
  const { hostname, protocol } = new URL(url);
  return protocol === "http:" ? [] : [`https://${hostname}/*`]; // without a port: it stands for all of them
}
