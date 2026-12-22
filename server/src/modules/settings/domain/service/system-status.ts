import type { SystemClients } from "@/modules/settings/domain/port/system-clients";

/** Reads external client status, available models and quota usage for Settings. */
export class SystemStatusService {
  constructor(private clients: SystemClients) {}

  listAvailableModels(): Promise<string[]> {
    return this.clients.modelList.list();
  }

  usedToday(model: string): Promise<number> {
    return this.clients.quotaLimiter.usedToday(model);
  }

  usedTodayAll(): Promise<Record<string, number>> {
    return this.clients.quotaLimiter.usedTodayAll();
  }

  summary(): { meta: boolean; metaUsage: number; metaPausedUntil: number | null; gemini: boolean } {
    return {
      meta: this.clients.metaClient.configured,
      metaUsage: this.clients.metaClient.usage,
      metaPausedUntil: this.clients.metaClient.pausedUntil,
      gemini: this.clients.geminiClient.configured,
    };
  }
}
