import type { Clock } from "@/modules/shared/domain/port/clock";
import type { PersonaProvider } from "@/modules/shared/domain/port/persona-provider";
import type { GeminiClient } from "@/modules/shared/infra/client/model/gemini-client";
import type { Database } from "@/modules/shared/infra/persistence/model/database";
import type { InboxChannel } from "./domain/port/inbox-channel";
import { InboxService } from "./domain/service/inbox-service";
import { GeminiReplyWriter } from "./infra/client/gemini-reply-writer";
import { InboxRepoImpl } from "./infra/persistence/inbox-repo-impl";

export type InboxModule = { inboxService: InboxService };

export type InboxModuleDeps = {
  database: Database;
  tenantId: string;
  /** Every enabled plugin's networks. */
  channels: readonly InboxChannel[];
  geminiClient: GeminiClient;
  textModels: string[];
  personaProvider: PersonaProvider;
  clock: Clock;
};

/** Wires one tenant's inbox. */
export function buildInboxModule(deps: InboxModuleDeps): InboxModule {
  return {
    inboxService: new InboxService({
      inboxRepo: new InboxRepoImpl(deps.database, deps.tenantId),
      channels: deps.channels,
      replyWriter: new GeminiReplyWriter(deps.geminiClient, deps.textModels),
      personaProvider: deps.personaProvider,
      clock: deps.clock,
    }),
  };
}
