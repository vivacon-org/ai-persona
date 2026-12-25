import {
  buildPublishingModule,
  AnalyticsService,
  AnalyticsRepo,
  PublicationRepoImpl,
  PublicationStatus,
  type PublicationRepo,
  type PublishingModule,
} from "@/modules/publishing";
import { buildAutopilotModule, type AutopilotModule } from "@/modules/autopilot";
import { buildBrowserModule, type BrowserModule } from "@/modules/browser";
import { buildInboxModule, type InboxModule } from "@/modules/inbox";
import { buildOffersModule, type OffersModule } from "@/modules/offers";
import { buildSettingsModule, type SettingsModule } from "@/modules/settings";
import { DAY, type Clock } from "@/modules/shared/domain/port/clock";
import type { Config } from "@/modules/shared/domain/valueobject/config";
import { DbSink } from "@/modules/shared/infra/logging/db-sink";
import { PersonaMediaStore } from "@/modules/shared/infra/storage/persona-media-store";
import { buildSharedModule, personaQuotaLimiter, type SharedModule } from "@/modules/shared/module";
import type { QuotaLimiter } from "@/modules/shared/infra/client/model/quota-limiter";
import type { FeatureChoices, PersonaKeyInfo, PersonaKeys } from "@/modules/accounts";
import { buildCharacterModule, type CharacterModule } from "@/modules/character";
import {
  buildStudioModule,
  CandidateRepoImpl,
  ResultRepoImpl,
  type CandidateRepo,
  type PublicationUsage,
  type ResultRepo,
  type StudioModule,
} from "@/modules/studio";
import { buildStorageModule, type StorageModule } from "@/modules/storage";
import { buildTrendsModule, HashtagCacheImpl, type HashtagCache, type TrendsModule } from "@/modules/trends";
import type { PluginConfig } from "@/plugins/model/plugin-config";
import type { Plugin } from "@/plugins/plugin";
import { PLUGINS } from "@/plugins/registry";
import { buildIntegrations, type Integrations } from "./integrations";
import type { Runtime, WatermarkFeature } from "./runtime";

export type Container = ReturnType<typeof buildContainer>;

/**
 * How long rows are kept (housekeeping, hourly on both runtimes). Every table that grows is listed here or trimmed on write:
 * trend_post_snapshots (PostRepoImpl.addSnapshot), trend_posts (TrendFetcher.prune). Kept for good: trend_sources, studio_ideas, studio_idea_assets in use,
 * studio_publications and their insights (social_post_metrics where source = 'insights_job'), settings, hashtag_quota (30 per week at most),
 * media_files (a row per stored file, capped by the storage limit), offers and link_pages (hand-made, capped by OFFER_LIMITS),
 * offer_earnings (one row per offer, month and currency, typed in by the user),
 * and the Persona tab's gallery and style presets (character_media, style_presets: hand-made lists, capped on write by CHARACTER_LIMITS).
 */
export const RETENTION_DAYS: {
  logs: number;
  apiCalls: number;
  sourceStats: number;
  analytics: number;
  inbox: number;
  watermark: number;
  offerStats: number;
  autopilotRuns: number;
  browserJobs: number;
} = {
  logs: DbSink.KEEP_DAYS,
  /** Gemini rate limiter: looks back one (Pacific) day at most. */
  apiCalls: 2,
  /** Follower growth shows 7 days. */
  sourceStats: 8,
  analytics: 90,
  /** Other people's comments: kept only as long as they are useful. */
  inbox: 90,
  /** Attempts on media that is no longer on the watermark list. */
  watermark: 365,
  /** Views and clicks of the link page: a year to compare with, and a month to spare. */
  offerStats: 400,
  /** Counted from the planned time. */
  autopilotRuns: 90,
  /** The limit of jobs looks back 24 hours. */
  browserJobs: 2,
};

/** The persona a container serves. Everything the container reads or writes belongs to this persona only. */
export type PersonaScope = {
  id: string;
  /** The persona made from the single-user app: may use the server's own local tools (see LEGACY_PERSONA_ID). */
  legacy: boolean;
  /** Any persona of the operator's own account: sees server setup details and may use the server's Workers AI. */
  operator: boolean;
  /** The persona's API keys, for Settings (saving one rebuilds the container). */
  keys: {
    list(): Promise<PersonaKeyInfo[]>;
    /** Saves or removes (null) keys in one transaction. */
    update(values: Record<string, string | null>): Promise<void>;
  };
  /** The provider accounts whose webhook events reach this persona. */
  webhookAccounts: {
    replace(pluginId: string, accountIds: readonly string[], live: boolean): Promise<void>;
    live(): Promise<boolean>;
  };
  /** The persona's decrypted keys, handed to its plugins (each gets only its own fields). */
  keyValues: PersonaKeys;
  /** Plugins the persona turned off on the Integrations page. */
  disabledPlugins: ReadonlySet<string>;
  /** Turns a plugin on or off (rebuilds the container). */
  setPluginEnabled(pluginId: string, enabled: boolean): Promise<void>;
  /** Which providers the persona chose for each part of the app. */
  featureChoices: FeatureChoices;
  /** Saves one feature's choice (rebuilds the container). */
  setFeatureChoice(feature: string, choice: Readonly<Record<string, boolean>>): Promise<void>;
};

/**
 * Composition root of one persona, shared by the Mac and Cloudflare: wires modules together for that persona's
 * config (its own API keys and settings) and data. What differs between runtimes comes in runtime.
 */
export function buildContainer(config: Config, runtime: Runtime, persona: PersonaScope) {
  if (!config.appSecret)
    throw new Error("APP_SECRET is empty: add it to ~/ai-persona/.env (Mac) or run npm run cf:secrets (Cloudflare)");
  const clock: Clock = { now: () => Date.now() };
  const personaId: string = persona.id;

  // One options object shared with TrendsService, updated in place when a setting changes.
  const trendOptions: {
    pageSize: { account: number; hashtag: number };
    everyHours: { account: number; hashtag: number };
    accountPriority: number;
  } = { pageSize: { account: 0, hashtag: 0 }, everyHours: { account: 0, hashtag: 0 }, accountPriority: 1 };
  const syncTrends: () => void = () => {
    trendOptions.pageSize.account = config.trends.accountPage;
    trendOptions.pageSize.hashtag = config.trends.hashtagPage;
    trendOptions.everyHours.account = config.trends.accountEveryHours;
    trendOptions.everyHours.hashtag = config.trends.hashtagEveryHours;
    trendOptions.accountPriority = config.trends.accountPriority;
  };
  syncTrends();

  const plugins: readonly Plugin[] = runtime.plugins ?? PLUGINS;
  const pluginConfig: PluginConfig = {
    metaGraphVersion: config.meta.version,
    // The same model list and limits objects the settings change in place, so a plugin always reads the current ones.
    gemini: config.gemini,
    media: config.media,
  };
  const settings: SettingsModule = buildSettingsModule({
    database: runtime.database,
    personaId,
    config,
    clock,
    onTuningChange: syncTrends,
    personaKeys: persona.keys,
    webhookAccounts: persona.webhookAccounts,
    oauthProviders: plugins.flatMap((plugin) => plugin.oauth?.(pluginConfig) ?? []),
    keys: persona.keyValues,
  });
  const storage: StorageModule = buildStorageModule({
    database: runtime.database,
    personaId,
    mediaStore: new PersonaMediaStore(runtime.media, personaId, persona.legacy),
    clock,
    limitBytes: config.storageLimitBytes,
  });
  const browser: BrowserModule = buildBrowserModule({
    database: runtime.database,
    personaId,
    mediaStore: storage.mediaStore,
    clock,
  });
  const quotaLimiter: QuotaLimiter = personaQuotaLimiter(runtime.database, personaId, config);
  // Every third-party service is a plugin (server/src/plugins/): built from the persona's own keys and linked accounts.
  const hashtagCache: HashtagCache = new HashtagCacheImpl(runtime.database, personaId);
  const integrations: Integrations = buildIntegrations({
    plugins,
    keys: persona.keyValues,
    disabled: persona.disabledPlugins,
    choices: persona.featureChoices,
    linkedAccounts: settings.socialOAuthService,
    settingsRepo: settings.settingsRepo,
    context: {
      personaId,
      config: pluginConfig,
      quotaLimiter,
      hashtagCache,
      // The server's Workers AI binding is the operator's own: never offered to other personas.
      aiBinding: persona.operator ? (runtime.aiBinding ?? null) : null,
      browserJobs: browser.browserJobs,
      clock,
    },
  });
  const { adapters }: Integrations = integrations;
  const shared: SharedModule = buildSharedModule({
    database: runtime.database,
    mediaStore: storage.mediaStore,
    logSinks: runtime.logSinks,
    logSinkRepo: settings.logService,
    quotaLimiter,
    textAi: adapters.textAi,
  });
  const candidateRepo: CandidateRepo = new CandidateRepoImpl(shared.database, personaId);
  const resultRepo: ResultRepo = new ResultRepoImpl(shared.database, personaId);
  const publicationRepo: PublicationRepo = new PublicationRepoImpl(shared.database, personaId);
  const publicationUsage: PublicationUsage = {
    usedResultIds: (): Promise<Set<string>> => publicationRepo.assetIds(),
    pendingResultIds: (): Promise<Set<string>> => publicationRepo.assetIds({ notStatus: PublicationStatus.PUBLISHED }),
  };
  const trends: TrendsModule = buildTrendsModule({
    database: shared.database,
    personaId,
    trendFeed: adapters.trendFeed,
    hashtagCache,
    clock: shared.clock,
    trendOptions,
  });
  const character: CharacterModule = buildCharacterModule({
    database: shared.database,
    personaId,
    mediaStore: shared.mediaStore,
    characterProvider: settings.characterRepo,
    clock: shared.clock,
    imageGenerator: adapters.imageGenerator,
    videoGenerator: adapters.videoGenerator,
    // A folder on the server's disk: the operator's own pictures, never offered to other personas.
    folderRefStore: persona.legacy ? (runtime.characterRefStore ?? null) : null,
  });
  const studio: StudioModule = buildStudioModule({
    database: shared.database,
    personaId,
    mediaStore: shared.mediaStore,
    textAi: adapters.textAi,
    characterProvider: settings.characterRepo,
    postRepo: trends.postRepo,
    postRefresher: trends.trendFetchService,
    publicationUsage,
    clock: shared.clock,
    candidateRepo,
    resultRepo,
    characterRenderService: character.characterRenderService,
    characterLibraryService: character.characterLibraryService,
    videoDownloader: adapters.videoDownloader,
    log: shared.log,
  });
  const { offersService }: OffersModule = buildOffersModule({
    database: shared.database,
    personaId,
    offerUsage: { publishedPosts: (): Promise<Map<string, number>> => publicationRepo.publishedByOffer() },
    clock: shared.clock,
  });
  const publishing: PublishingModule = buildPublishingModule({
    database: shared.database,
    personaId,
    mediaStore: shared.mediaStore,
    publishers: adapters.publishers,
    insightsFeeds: adapters.insightsFeeds,
    aiWriter: studio.aiWriter,
    characterProvider: settings.characterRepo,
    postRepo: trends.postRepo,
    candidateRepo,
    resultRepo,
    offersService,
    clock: shared.clock,
    publicationRepo,
  });

  const { inboxService }: InboxModule = buildInboxModule({
    database: shared.database,
    personaId,
    channels: adapters.inboxChannels,
    textAi: adapters.textAi,
    characterProvider: settings.characterRepo,
    offersService,
    clock: shared.clock,
  });

  // Local-only tool of the operator: never offered to other personas.
  const watermark: WatermarkFeature | null = persona.legacy
    ? (runtime.watermark?.(shared.log, config.gemini.apiKey) ?? null)
    : null;

  // Works through the same services as the tabs, so it follows the same rules and limits as the user.
  const autopilot: AutopilotModule = buildAutopilotModule({
    database: shared.database,
    personaId,
    settingsRepo: settings.settingsRepo,
    textAi: adapters.textAi,
    trendsService: trends.trendsService,
    trendFetchService: trends.trendFetchService,
    candidatesService: studio.candidatesService,
    characterLibraryService: character.characterLibraryService,
    characterRenderService: character.characterRenderService,
    postsService: publishing.postsService,
    publishingService: publishing.publishingService,
    offersService,
    watermarkCleaner: watermark,
    clock: shared.clock,
  });

  const analyticsRepo: AnalyticsRepo = new AnalyticsRepo(shared.database, personaId);
  const analyticsService: AnalyticsService = new AnalyticsService(
    adapters.analyticsSources,
    analyticsRepo,
    shared.clock,
    RETENTION_DAYS.analytics,
  );

  /** Hourly on both runtimes, per persona: old trend posts, discarded Flow images (all images past mediaMaxAgeDays on KV), rows past RETENTION_DAYS. The app log is pruned for all personas at once (platform housekeeping). */
  async function housekeeping(): Promise<void> {
    const ago: (days: number) => number = (days: number) => shared.clock.now() - days * DAY;
    await trends.trendFetchService.prune();
    await studio.cleanupService.discardedImages(shared.log);
    if (runtime.mediaMaxAgeDays !== null) {
      await studio.cleanupService.staleImages(runtime.mediaMaxAgeDays, shared.log);
    }
    await storage.storageService.pruneTemporary();
    await shared.quotaLimiter.prune(ago(RETENTION_DAYS.apiCalls));
    await trends.trendStatsService.pruneSourceStats(ago(RETENTION_DAYS.sourceStats));
    await analyticsRepo.prune(ago(RETENTION_DAYS.analytics));
    await inboxService.prune(ago(RETENTION_DAYS.inbox));
    await offersService.pruneStats(ago(RETENTION_DAYS.offerStats));
    await autopilot.prune(ago(RETENTION_DAYS.autopilotRuns));
    await browser.prune(ago(RETENTION_DAYS.browserJobs));
    await watermark?.prune(ago(RETENTION_DAYS.watermark));
  }

  return {
    personaId,
    /** The owner account runs the service: it alone sees server setup details and the local tools. */
    operator: persona.operator,
    runtime: runtime.name,
    config,
    log: shared.log,
    personaKeys: persona.keys,
    integrations,
    setPluginEnabled: persona.setPluginEnabled,
    setFeatureChoice: persona.setFeatureChoice,
    modelList: shared.modelList,
    socialOAuthService: settings.socialOAuthService,
    tuningService: settings.tuningService,
    characterRepo: settings.characterRepo,
    characterLibraryService: character.characterLibraryService,
    characterRenderService: character.characterRenderService,
    logService: settings.logService,
    sourcesService: trends.sourcesService,
    trendFetchService: trends.trendFetchService,
    trendsService: trends.trendsService,
    trendStatsService: trends.trendStatsService,
    candidatesService: studio.candidatesService,
    postsService: publishing.postsService,
    publishingService: publishing.publishingService,
    insightsService: publishing.insightsService,
    analyticsService,
    storageService: storage.storageService,
    browserLinkService: browser.browserLinkService,
    browserWorkerService: browser.browserWorkerService,
    inboxService,
    offersService,
    autopilotSettingsService: autopilot.autopilotSettingsService,
    autopilotPlanService: autopilot.autopilotPlanService,
    autopilotMakerService: autopilot.autopilotMakerService,
    autopilotReviewService: autopilot.autopilotReviewService,
    postQueueService: autopilot.postQueueService,
    inboxLive: persona.webhookAccounts.live,
    /** Hourly on both runtimes: renews linked OAuth tokens before they expire (see SocialOAuth.keepAlive). */
    refreshConnections: (): Promise<void> =>
      settings.socialOAuthService.keepAlive(shared.log, (provider) => !persona.disabledPlugins.has(provider)),
    watermark,
    videoDownload: !!adapters.videoDownloader,
    housekeeping,
  };
}
