import type { BridgeStatus, WorkerJob } from "../protocol.ts";
import type { BackgroundReply, BackgroundRequest } from "./messages.ts";
import { loadConnection } from "./settings.ts";

async function bridge(path: string, init: RequestInit = {}): Promise<Response> {
  const { bridgeUrl, key } = await loadConnection();
  if (!key) throw new Error("Paste the extension's key first.");
  const headers = new Headers(init.headers);
  headers.set("authorization", `Bearer ${key}`);
  const response = await fetch(`${bridgeUrl}/v1/${path}`, { ...init, headers }).catch(() => {
    throw new Error("The bridge does not answer. Start it with: npm start");
  });
  if (response.ok) return response;
  const { error } = (await response.json().catch(() => ({}))) as { error?: string };
  throw new Error(error ?? `The bridge answered HTTP ${response.status}`);
}

const post = (path: string, value: unknown = {}): Promise<Response> =>
  bridge(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(value) });

/** Instagram takes JPEG only, and here is a browser that can make one. */
async function asJpeg(file: Blob): Promise<Blob> {
  if (!/^image\/(?:png|webp)/.test(file.type)) return file;
  const picture = await createImageBitmap(file);
  const canvas = new OffscreenCanvas(picture.width, picture.height);
  const context = canvas.getContext("2d");
  if (!context) return file;
  context.fillStyle = "#fff"; // JPEG has no transparency
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(picture, 0, 0);
  return canvas.convertToBlob({ type: "image/jpeg", quality: 0.95 });
}

async function sendOutput(jobId: string, result: Blob, width: number, height: number): Promise<void> {
  const file = await asJpeg(result);
  const type = file.type.split(";")[0] ?? "";
  await bridge(`worker/jobs/${jobId}/output?width=${width}&height=${height}`, {
    method: "POST",
    headers: { "content-type": type },
    body: file,
  });
}

/** Only from addresses in the manifest, or that the user allowed; the browser refuses the rest. */
async function download(url: string): Promise<Blob> {
  const { protocol, host } = new URL(url);
  if (protocol !== "https:") throw new Error("The result has no web address.");
  const response = await fetch(url, { credentials: "include" }).catch(() => {
    throw new Error(`The result could not be read from ${host}. Press "Allow downloads from Google" in the extension.`);
  });
  if (!response.ok) throw new Error(`The result could not be read: HTTP ${response.status} from ${host}`);
  const file = await response.blob();
  if (!/^(?:image|video)\//.test(file.type)) throw new Error(`${host} sent no picture or video, but "${file.type}".`);
  return file;
}

async function answer(request: BackgroundRequest): Promise<BackgroundReply> {
  switch (request.type) {
    case "claim":
      return {
        ok: true,
        job: ((await (await post("worker/claim", { worker: request.worker })).json()) as { job: WorkerJob | null }).job,
      };
    case "status":
      return { ok: true, status: (await (await bridge("status")).json()) as BridgeStatus };
    case "resume":
      return { ok: true, status: (await (await post("worker/resume")).json()) as BridgeStatus };
    case "probe":
      return { ok: true, bytes: (await download(request.url)).size };
    case "output-url":
      await sendOutput(request.jobId, await download(request.url), request.width, request.height);
      return { ok: true };
    case "output-data": {
      const bytes = Uint8Array.from(atob(request.data), (char) => char.charCodeAt(0));
      await sendOutput(request.jobId, new Blob([bytes], { type: request.mimeType }), request.width, request.height);
      return { ok: true };
    }
    case "fail":
      await post(`worker/jobs/${request.jobId}/fail`, { message: request.message });
      return { ok: true };
    case "pause":
      await post("worker/pause", { reason: request.reason });
      return { ok: true };
  }
}

chrome.runtime.onMessage.addListener((request: BackgroundRequest, _sender, reply: (value: BackgroundReply) => void) => {
  answer(request)
    .then(reply)
    .catch((error: unknown) => reply({ ok: false, error: error instanceof Error ? error.message : String(error) }));
  return true; // the reply comes later
});
