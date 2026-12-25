import { DomainError } from "@/modules/shared/domain/valueobject/domain-error";
import type { ImageGenerator } from "@/modules/character/domain/port/image-generator";
import type { GenerateImageInput, GeneratedImage } from "@/modules/character/domain/valueobject/image-gen";
import { fromBase64 } from "@/modules/shared/domain/util/base64";
import type {
  CloudflareAiBinding,
  CloudflareAiRestConfig,
} from "@/modules/shared/infra/client/model/cloudflare-ai-binding";

export const DEFAULT_CF_IMAGE_MODEL: "@cf/black-forest-labs/flux-2-klein-4b" = "@cf/black-forest-labs/flux-2-klein-4b";
/** Slower and dearer, and much better at real skin, light and keeping several reference pictures together. */
export const BEST_CF_IMAGE_MODEL: "@cf/black-forest-labs/flux-2-dev" = "@cf/black-forest-labs/flux-2-dev";

function sniffMimeType(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return "image/jpeg";
  if (bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46) return "image/webp";
  return "image/png";
}

/** Generates images via Cloudflare Workers AI (either Worker `env.AI` binding or REST API in local Node). */
export class CloudflareImageGenerator implements ImageGenerator {
  constructor(
    private target: { binding: CloudflareAiBinding } | { rest: CloudflareAiRestConfig },
    /** Asked on each call: the quality setting can change while this object lives. */
    private model: () => string = () => DEFAULT_CF_IMAGE_MODEL,
  ) {}

  /** Lists one model: proves the account ID and the token (with Workers AI permission) without generating anything. */
  async check(): Promise<string> {
    if ("binding" in this.target) return "Workers AI binding of this server";
    const { accountId, apiToken }: CloudflareAiRestConfig = this.target.rest;
    const res: Response = await fetch(
      `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(accountId)}/ai/models/search?per_page=1`,
      { headers: { Authorization: `Bearer ${apiToken}` }, signal: AbortSignal.timeout(10_000) },
    );
    const json: { success?: boolean; errors?: { message?: string }[] } = (await res.json().catch(() => ({}))) as {
      success?: boolean;
      errors?: { message?: string }[];
    };
    if (!res.ok || json.success === false)
      throw new DomainError(json.errors?.[0]?.message || `Cloudflare answered HTTP ${res.status}`);
    return "Token works: Workers AI is reachable";
  }

  async generate(input: GenerateImageInput): Promise<GeneratedImage> {
    const model: string = this.model();
    const form: FormData = new FormData();
    form.append("prompt", input.prompt);
    form.append("width", String(input.width));
    form.append("height", String(input.height));
    const refs: typeof input.references = input.references.slice(0, 4);
    refs.forEach((ref, index) => {
      const copy: Uint8Array<ArrayBuffer> = new Uint8Array(ref.bytes);
      form.append(`input_image_${index}`, new Blob([copy], { type: ref.mimeType }), ref.name);
    });

    let base64: string | undefined;
    if ("binding" in this.target) {
      const serialized: Response = new Response(form);
      const contentType: string = serialized.headers.get("content-type") ?? "";
      if (!serialized.body || !contentType) throw new DomainError("Could not encode Cloudflare AI form request");
      const out: { image?: string } = await this.target.binding.run(model, {
        multipart: { body: serialized.body, contentType },
      });
      base64 = out.image;
    } else {
      const { accountId, apiToken }: CloudflareAiRestConfig = this.target.rest;
      const url: string = `https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/run/${model}`;
      const res: Response = await fetch(url, {
        method: "POST",
        headers: { Authorization: `Bearer ${apiToken}` },
        body: form,
      });
      const json: { success?: boolean; errors?: { message?: string }[]; result?: { image?: string }; image?: string } =
        (await res.json().catch(() => ({}))) as {
          success?: boolean;
          errors?: { message?: string }[];
          result?: { image?: string };
          image?: string;
        };
      if (!res.ok || json.success === false) {
        const msg: string = json.errors?.[0]?.message || `Cloudflare AI error (${res.status})`;
        throw new DomainError(msg);
      }
      base64 = json.result?.image ?? json.image;
    }

    if (!base64) throw new DomainError("Cloudflare AI returned no image");
    const bytes: Uint8Array<ArrayBuffer> = fromBase64(base64);
    return {
      bytes,
      mimeType: sniffMimeType(bytes),
      width: input.width,
      height: input.height,
    };
  }
}
