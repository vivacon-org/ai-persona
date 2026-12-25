import type { Clock } from "@/modules/shared/domain/port/clock";
import type { MediaStore } from "@/modules/shared/domain/port/media-store";
import type { Database } from "@/modules/shared/infra/persistence/model/database";
import type { BrowserJobRepo } from "./domain/port/browser-job-repo";
import type { BrowserJobs } from "./domain/port/browser-jobs";
import type { BrowserLinkRepo } from "./domain/port/browser-link-repo";
import { BrowserJobsService } from "./domain/service/browser-jobs-service";
import { BrowserLinkService } from "./domain/service/browser-link-service";
import { BrowserWorkerService } from "./domain/service/browser-worker-service";
import { BrowserJobRepoImpl } from "./infra/persistence/browser-job-repo-impl";
import { BrowserLinkRepoImpl } from "./infra/persistence/browser-link-repo-impl";

export type BrowserModule = {
  /** For plugins. */
  browserJobs: BrowserJobs;
  /** For the extension. */
  browserWorkerService: BrowserWorkerService;
  browserLinkService: BrowserLinkService;
  prune(before: number): Promise<void>;
};

export type BrowserModuleDeps = {
  database: Database;
  personaId: string;
  mediaStore: MediaStore;
  clock: Clock;
  wait?: (ms: number) => Promise<void>;
};

/** Wires the work that the user's own browser does for one persona. */
export function buildBrowserModule(deps: BrowserModuleDeps): BrowserModule {
  const { database, personaId, mediaStore, clock } = deps;
  const wait: (ms: number) => Promise<void> = deps.wait ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  const browserJobRepo: BrowserJobRepo = new BrowserJobRepoImpl(database, personaId);
  const browserLinkRepo: BrowserLinkRepo = new BrowserLinkRepoImpl(database, personaId);
  const browserLinkService: BrowserLinkService = new BrowserLinkService(browserLinkRepo, browserJobRepo, clock);
  return {
    browserJobs: new BrowserJobsService(browserJobRepo, browserLinkService, mediaStore, clock, wait),
    browserWorkerService: new BrowserWorkerService(
      browserJobRepo,
      browserLinkRepo,
      browserLinkService,
      mediaStore,
      clock,
      wait,
    ),
    browserLinkService,
    prune: (before) => browserJobRepo.prune(before),
  };
}
