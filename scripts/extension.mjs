import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { crc32 } from "node:zlib";
import { bundleExtension } from "../flow-bridge/extension-bundle.mjs";

const root = resolve(import.meta.dirname, "..");
const FOLDER = "flow-bridge-extension";
const DATE = 0x21; // 1 January 1980, the first day of the format: the same files give the same archive

/** A ZIP archive without compression: enough for a few small text files, and no package needed. */
export function zip(files) {
  const parts = [];
  const directory = [];
  let offset = 0;
  for (const { name, data } of files) {
    const path = Buffer.from(name);
    const about = Buffer.alloc(26); // what both headers say about the file
    about.writeUInt16LE(20, 0); // version needed
    about.writeUInt16LE(DATE, 8);
    about.writeUInt32LE(crc32(data), 10);
    about.writeUInt32LE(data.length, 14);
    about.writeUInt32LE(data.length, 18);
    about.writeUInt16LE(path.length, 22);
    const place = Buffer.alloc(14);
    place.writeUInt32LE(offset, 10);
    parts.push(Buffer.from("PK\x03\x04"), about, path, data);
    directory.push(Buffer.from("PK\x01\x02\x14\x00", "latin1"), about, place, path);
    offset += 30 + path.length + data.length;
  }
  const list = Buffer.concat(directory);
  const end = Buffer.alloc(18);
  end.writeUInt16LE(files.length, 4);
  end.writeUInt16LE(files.length, 6);
  end.writeUInt32LE(list.length, 8);
  end.writeUInt32LE(offset, 12);
  return Buffer.concat([...parts, list, Buffer.from("PK\x05\x06"), end]);
}

/** Puts the Chrome extension into the client, for the download in Settings → Connections. */
export function packExtension() {
  const { buildSync } = createRequire(resolve(root, "server/package.json"))("esbuild");
  const folder = mkdtempSync(join(tmpdir(), "flow-bridge-"));
  try {
    bundleExtension(buildSync, folder);
    const files = readdirSync(folder).sort();
    writeFileSync(
      resolve(root, "client/public/browser-extension.zip"),
      zip(files.map((name) => ({ name: `${FOLDER}/${name}`, data: readFileSync(join(folder, name)) }))),
    );
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}
