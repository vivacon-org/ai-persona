import type { QuotaLimiter } from "@/modules/shared/infra/client/model/quota-limiter";
import type { JsonObject } from "@/modules/shared/domain/valueobject/json-value";
import { DomainError } from "@/modules/shared/domain/valueobject/domain-error";
import { ProviderError } from "@/modules/shared/domain/valueobject/provider-error";
import { QuotaExhausted } from "@/modules/shared/domain/valueobject/quota-exhausted";
import type { GeminiInteraction } from "./model/gemini-interaction";

/** Pictures and clips go to Google directly: an AI Gateway only carries the text calls. */
export const GOOGLE_AI_BASE: string = "https://generativelanguage.googleapis.com/v1beta";
const API_REVISION: string = "2026-05-20";

type Content = NonNullable<NonNullable<GeminiInteraction["steps"]>[number]["content"]>[number];

/** One paid generation (a picture or a clip) through Google's Interactions API, with our own ceiling per day. */
export class GeminiInteractions {
  constructor(
    private apiKey: string,
    private quotaLimiter: QuotaLimiter,
    private http: typeof fetch = (input, init) => fetch(input, init), // wrapped: Workers reject a detached fetch
  ) {}

  /**
   * Asks for one picture or clip and returns the finished one with the answer it came in. cap: the most calls per day
   * over all of cap.models, so a loop gone wrong cannot empty the customer's account.
   */
  async create(
    body: JsonObject & { model: string },
    wanted: "image" | "video",
    cap: { models: readonly string[]; perDay: number; what: string },
    timeoutMs: number,
  ): Promise<{ media: Content; interaction: GeminiInteraction }> {
    if (!this.apiKey) throw new ProviderError("Gemini API key is not set: add it in Settings → Connections");
    const used: Record<string, number> = await this.quotaLimiter.usedTodayAll();
    const today: number = cap.models.reduce((sum, model) => sum + (used[model] ?? 0), 0);
    if (today >= cap.perDay)
      throw new QuotaExhausted(
        `the app's safety limit of ${cap.perDay} ${cap.what} a day is reached (resets at midnight Pacific)`,
      );
    await this.quotaLimiter.acquire(body.model);
    const response: Response = await this.send(body, timeoutMs);
    const interaction: GeminiInteraction = (await response.json().catch(() => ({}))) as GeminiInteraction;
    const reason: string = interaction.error?.message?.split("\n")[0] ?? "";
    // Not "used up": it stays 0 until billing is on, so waiting for tomorrow does not help.
    if (response.status === 429 && /\blimit: 0\b/.test(reason))
      throw new DomainError(
        "Google makes no pictures or videos with a free Gemini key. Turn on billing for the key, or connect another AI for them in Settings → Connections.",
        "unavailable",
      );
    if (response.status === 429)
      throw new QuotaExhausted(
        `${body.model}: ${reason || "quota used up"} Pictures and videos need a Gemini key with billing turned on.`,
      );
    if (!response.ok) throw new ProviderError(reason || `${body.model}: HTTP ${response.status}`, "Google Gemini");
    const content: Content[] = (interaction.steps ?? [])
      .filter((step) => step.type === "model_output")
      .flatMap((step) => step.content ?? []);
    // A thinking model may show drafts first: the last one is the finished one.
    const media: Content | undefined = content.findLast((part) => part.type === wanted);
    if (!media) {
      const words: string = content.find((part) => part.text)?.text?.slice(0, 200) ?? "";
      throw new ProviderError(
        `${body.model} made no ${wanted} (${reason || words || interaction.status || "no reason given"})`,
        "Google Gemini",
      );
    }
    return { media, interaction };
  }

  /** Google keeps a stored interaction for weeks; ours is removed once its result is here. Never fails the caller. */
  async forget(interaction: GeminiInteraction): Promise<void> {
    if (!interaction.id) return;
    await this.http(`${GOOGLE_AI_BASE}/interactions/${encodeURIComponent(interaction.id)}`, {
      method: "DELETE",
      headers: { "x-goog-api-key": this.apiKey, "Api-Revision": API_REVISION },
    }).catch(() => undefined);
  }

  private async send(body: JsonObject, timeoutMs: number): Promise<Response> {
    try {
      return await this.http(`${GOOGLE_AI_BASE}/interactions`, {
        method: "POST",
        headers: {
          "x-goog-api-key": this.apiKey,
          "Content-Type": "application/json",
          "Api-Revision": API_REVISION,
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch {
      throw new ProviderError("No answer in time. Try again in a few minutes.", "Google Gemini");
    }
  }
}
