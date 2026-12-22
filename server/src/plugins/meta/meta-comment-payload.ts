import { asJsonObject } from "@/modules/shared/domain/util/json-object";
import { DomainError } from "@/modules/shared/domain/valueobject/domain-error";
import type { JsonObject, JsonValue } from "@/modules/shared/domain/valueobject/json-value";
import { MetaError } from "@/modules/shared/infra/client/meta-error";

/** How much one sync reads: the latest posts, their comments, and each comment's replies. */
export const INBOX_PAGE = { posts: "10", comments: 25, replies: 10 } as const;

export function stringOf(value: JsonValue | undefined): string | null {
  return typeof value === "string" && value ? value : null;
}

/** The rows of a Graph API edge ({ data: [...] }). */
export function rowsOf(value: JsonValue | undefined): JsonObject[] {
  const data: JsonValue | undefined = asJsonObject(value).data;
  return Array.isArray(data) ? data.map(asJsonObject) : [];
}

/** A request that got no answer may still have posted the reply: say so instead of inviting a second one. */
export async function sendReply(network: string, post: () => Promise<JsonObject>): Promise<string | null> {
  try {
    return stringOf((await post()).id);
  } catch (error) {
    if (error instanceof MetaError) throw error;
    throw new DomainError(`No answer from ${network}. Check the post before sending the reply again.`, "unavailable");
  }
}
