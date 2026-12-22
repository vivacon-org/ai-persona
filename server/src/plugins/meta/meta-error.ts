import { ProviderError } from "@/modules/shared/domain/valueobject/provider-error";

export class MetaError extends ProviderError {
  constructor(message: string) {
    super(message, "Meta");
  }
}
