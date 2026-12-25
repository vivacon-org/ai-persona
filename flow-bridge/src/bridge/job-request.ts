import type { JobFile, JobRequest } from "../protocol.ts";
import { BridgeError } from "./bridge-error.ts";

const MAX_PROMPT = 20_000;
const MAX_FILES = 4;
const IMAGE_TYPES: readonly string[] = ["image/png", "image/jpeg", "image/webp"];
const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;

function record(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};
}

function parseFile(value: unknown): JobFile {
  const { name, mimeType, data } = record(value);
  if (typeof mimeType !== "string" || !IMAGE_TYPES.includes(mimeType))
    throw new BridgeError(400, "files: only PNG, JPEG and WebP pictures.");
  if (typeof data !== "string" || !BASE64.test(data)) throw new BridgeError(400, "files: data must be base64.");
  return { name: typeof name === "string" && name ? name.slice(0, 100) : "picture", mimeType, data };
}

export function parseJobRequest(value: unknown): JobRequest {
  const { kind, prompt, files = [], tall = false } = record(value);
  if (kind !== "image" && kind !== "video") throw new BridgeError(400, 'kind must be "image" or "video".');
  if (typeof prompt !== "string" || !prompt.trim()) throw new BridgeError(400, "prompt is missing.");
  if (prompt.length > MAX_PROMPT) throw new BridgeError(400, `prompt is over ${MAX_PROMPT} characters.`);
  if (!Array.isArray(files) || files.length > MAX_FILES)
    throw new BridgeError(400, `files must be a list of at most ${MAX_FILES} pictures.`);
  if (typeof tall !== "boolean") throw new BridgeError(400, "tall must be true or false.");
  return { kind, prompt: prompt.trim(), files: files.map(parseFile), tall: tall && kind === "image" };
}
