import type { Clock } from "@/modules/shared/domain/port/clock";
import type { CharacterProvider } from "@/modules/shared/domain/port/character-provider";
import type { TextAi } from "@/modules/shared/domain/port/text-ai";
import type { Database } from "@/modules/shared/infra/persistence/model/database";
import type { OffersService } from "@/modules/offers";
import type { InboxChannel } from "./domain/port/inbox-channel";
import { InboxService } from "./domain/service/inbox-service";
import { TextAiReplyWriter } from "./infra/client/text-ai-reply-writer";
import { InboxRepoImpl } from "./infra/persistence/inbox-repo-impl";

export type InboxModule = { inboxService: InboxService };

export type InboxModuleDeps = {
  database: Database;
  personaId: string;
  /** Every enabled plugin's networks. */
  channels: readonly InboxChannel[];
  textAi: TextAi;
  characterProvider: CharacterProvider;
  offersService: OffersService;
  clock: Clock;
};

/** Wires one persona's inbox. */
export function buildInboxModule(deps: InboxModuleDeps): InboxModule {
  return {
    inboxService: new InboxService({
      inboxRepo: new InboxRepoImpl(deps.database, deps.personaId),
      channels: deps.channels,
      replyWriter: new TextAiReplyWriter(deps.textAi),
      characterProvider: deps.characterProvider,
      offersService: deps.offersService,
      clock: deps.clock,
    }),
  };
}
