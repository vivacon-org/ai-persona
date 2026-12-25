import type { BrowserJobs } from "@/modules/browser";
import { DomainError } from "@/modules/shared/domain/valueobject/domain-error";

const refuse = async (): Promise<never> => {
  throw new DomainError("Connect your browser first.", "unavailable");
};

/** While the plugin is off. */
export const NO_BROWSER: BrowserJobs = { connected: async () => false, check: refuse, make: refuse };
