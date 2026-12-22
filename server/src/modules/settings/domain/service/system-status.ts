import type { KeyTestDeps } from "@/modules/settings/domain/port/key-test-deps";
import type { SystemClients } from "@/modules/settings/domain/port/system-clients";
import type { KeyGroup } from "@/modules/settings/domain/valueobject/key-info";
import { testKeys } from "./keys";

/** Reads external client status, available models, quota usage, and runs key checks for Settings. */
export class SystemStatusService {
  constructor(
    private clients: SystemClients,
    private imageGenerator: KeyTestDeps["imageGenerator"] = null,
  ) {}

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

  testKeys(group: KeyGroup): Promise<{ ok: boolean; message: string }> {
    return testKeys(
      {
        metaClient: this.clients.metaClient,
        youtubeClient: this.clients.youtubeClient,
        tiktokClient: this.clients.tiktokClient,
        geminiClient: this.clients.geminiClient,
        imageGenerator: this.imageGenerator ?? null,
      },
      group,
    );
  }
}
