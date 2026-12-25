import { describe, expect, it } from "vitest";
import { originsFor, parseCode } from "../src/extension/connection.ts";

const KEY = "bw_0123456789abcdef0123456789abcdef";

describe("the connection code", () => {
  it("holds the address of the app or of the bridge, and the key", () => {
    expect(parseCode(` https://my-app.example:26228/api/browser#${KEY}\n`)).toEqual({
      url: "https://my-app.example:26228/api/browser",
      key: KEY,
    });
    expect(parseCode(`http://127.0.0.1:8790/v1#${KEY}`).url).toBe("http://127.0.0.1:8790/v1");
    expect(parseCode(`http://localhost:8787/api/browser/#${KEY}`).url).toBe("http://localhost:8787/api/browser");
  });

  it("never sends the key unencrypted over a network", () => {
    expect(() => parseCode(`http://my-app.example/api/browser#${KEY}`)).toThrow("https://");
    expect(() => parseCode(`http://127.0.0.1.evil.example/v1#${KEY}`)).toThrow("https://");
    expect(() => parseCode(`javascript:alert(1)#${KEY}`)).toThrow("https://");
  });

  it("says when it is not a code", () => {
    for (const code of [
      "",
      KEY,
      "https://my-app.example/api/browser",
      "https://a.example/#short",
      `https://me@a.example/#${KEY}`,
    ])
      expect(() => parseCode(code)).toThrow("not a connection code");
  });

  it("asks for the app's address only, and for nothing on this computer", () => {
    expect(originsFor(parseCode(`https://my-app.example:26228/api/browser#${KEY}`))).toEqual([
      "https://my-app.example/*",
    ]);
    expect(originsFor(parseCode(`http://localhost:8787/api/browser#${KEY}`))).toEqual([]);
  });
});
