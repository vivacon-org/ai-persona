import { toBase64 } from "@/modules/shared/domain/util/base64";
import { asJsonObject } from "@/modules/shared/domain/util/json-object";
import type { JsonObject } from "@/modules/shared/domain/valueobject/json-value";
import { MAX_UPLOAD_BYTES } from "@/modules/shared/domain/valueobject/media-item";
import { ProviderError } from "@/modules/shared/domain/valueobject/provider-error";
import type { BridgeJob } from "./model/bridge-job";
import type { BridgeMedia } from "./model/bridge-media";
import type { BridgeOrder } from "./model/bridge-order";

const SERVICE: string = "Google Flow";
const POLL_MS: number = 3_000;
const REQUEST_TIMEOUT_MS: number = 60_000;
export const FLOW_NOT_SET_UP: string =
  "This server has no Flow bridge. Set MEDIA_BRIDGE_URL and start flow-bridge (see flow-bridge/README.md).";

function sideOf(value: unknown): number | null {
  return typeof value === "number" && value > 0 ? value : null;
}

function parseJob(value: unknown): BridgeJob {
  const job: JsonObject = asJsonObject(value);
  if (typeof job.id !== "string" || typeof job.status !== "string")
    throw new ProviderError("The Flow bridge gave an unexpected answer.", SERVICE);
  const output: JsonObject = asJsonObject(job.output);
  return {
    id: job.id,
    status: job.status,
    error: typeof job.error === "string" ? job.error : null,
    output:
      typeof output.mimeType === "string"
        ? { mimeType: output.mimeType, width: sideOf(output.width), height: sideOf(output.height) }
        : null,
  };
}

/** Orders pictures and videos from flow-bridge, which makes them in the user's own Google Flow tab. */
export class FlowBridgeClient {
  constructor(
    /** The operator's setting, never the customer's: a server must not call addresses that a customer types. */
    private baseUrl: string | null,
    private key: string,
    private http: typeof fetch = (input, init) => fetch(input, init),
    private wait: (ms: number) => Promise<void> = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  ) {}

  get configured(): boolean {
    return this.key !== "";
  }

  /** Free: asks the bridge how it is and starts nothing in Flow. */
  async check(): Promise<string> {
    if (!this.configured) throw new Error("Set the key of the Flow bridge");
    const status: JsonObject = asJsonObject(await (await this.call("status")).json());
    if (typeof status.paused === "string") throw new Error(`The Flow bridge is paused: ${status.paused}`);
    if (status.extension !== true)
      throw new Error("The bridge runs, but no Flow tab is connected. Open Flow and turn the extension on.");
    return `Flow tab connected, ${Number(status.usedToday)} of ${Number(status.dailyLimit)} jobs used today`;
  }

  async make({ kind, prompt, pictures, timeoutMs, tall = false }: BridgeOrder): Promise<BridgeMedia> {
    const files: JsonObject[] = pictures.map(({ name, mimeType, bytes }) => ({
      name,
      mimeType,
      data: toBase64(bytes),
    }));
    let job: BridgeJob = parseJob(
      await (
        await this.call("jobs", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ kind, prompt, files, ...(tall ? { tall } : {}) }),
        })
      ).json(),
    );
    for (let waited: number = 0; job.status === "queued" || job.status === "running"; waited += POLL_MS) {
      if (waited >= timeoutMs) {
        // Takes back a job that has not started. One that has goes on: asking again for the same gets its result.
        await this.call(`jobs/${job.id}`, { method: "DELETE" }).catch(() => undefined);
        throw new ProviderError(
          "Flow took too long. Try again: a result that is still coming is not made twice.",
          SERVICE,
        );
      }
      await this.wait(POLL_MS);
      job = parseJob(await (await this.call(`jobs/${job.id}`)).json());
    }
    if (job.status !== "done" || !job.output) throw new ProviderError(job.error ?? "Flow made nothing.", SERVICE);
    return { ...job.output, bytes: await this.download(job.id) };
  }

  private async download(id: string): Promise<Uint8Array> {
    const response: Response = await this.call(`jobs/${id}/output`);
    if (Number(response.headers.get("content-length")) > MAX_UPLOAD_BYTES) {
      await response.body?.cancel();
      throw new ProviderError("The file is over 25 MB. Choose a smaller size in Flow.", SERVICE);
    }
    return new Uint8Array(await response.arrayBuffer());
  }

  private async call(path: string, init: RequestInit = {}): Promise<Response> {
    if (!this.baseUrl) throw new ProviderError(FLOW_NOT_SET_UP, SERVICE);
    const headers: Headers = new Headers(init.headers);
    headers.set("authorization", `Bearer ${this.key}`);
    const response: Response = await this.http(`${this.baseUrl}/v1/${path}`, {
      ...init,
      headers,
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    }).catch(() => {
      throw new ProviderError("The Flow bridge does not answer. Start it on the computer with the Flow tab.", SERVICE);
    });
    if (response.ok) return response;
    if (response.status === 401 || response.status === 403)
      throw new ProviderError("The Flow bridge does not accept this key. Make a new one and save it.", SERVICE);
    const { error }: JsonObject = asJsonObject(await response.json().catch(() => null));
    throw new ProviderError(typeof error === "string" ? error : `HTTP ${response.status}`, SERVICE);
  }
}
