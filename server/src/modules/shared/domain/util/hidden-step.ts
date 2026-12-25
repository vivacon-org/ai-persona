import { ProviderError } from "@/modules/shared/domain/valueobject/provider-error";
import { UnansweredError } from "@/modules/shared/domain/valueobject/unanswered-error";

/** A step before anything is public (an upload, a draft): when its answer is lost nothing was posted, and trying again is safe. */
export async function hiddenStep<T>(step: Promise<T>): Promise<T> {
  try {
    return await step;
  } catch (error) {
    if (!(error instanceof UnansweredError)) throw error;
    throw new ProviderError(
      error.detail || "Could not be reached. Nothing was posted, so you can try again.",
      error.service,
    );
  }
}
