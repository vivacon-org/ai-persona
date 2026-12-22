import {
  buildPublishingModule,
  analyticsPlatforms,
  type AnalyticsPlatform,
  AnalyticsClient,
  AnalyticsService,
  AnalyticsRepo,
  PublicationRepoImpl,
  PublicationStatus,
  type PublicationRepo,
  type PublishingModule,
} from "@/modules/publishing";
import { buildInboxModule, type InboxModule } from "@/modules/inbox";
import { buildSettingsModule, SystemStatusService, type SettingsModule } from "@/modules/settings";
import { DAY, type Clock } from "@/modules/shared/domain/port/clock";
import type { Config } from "@/modules/shared/domain/valueobject/config";
import { DbSink } from "@/modules/shared/infra/logging/db-sink";
import { TenantMediaStore } from "@/modules/shared/infra/storage/tenant-media-store";
import { buildSharedModule, tenantQuotaLimiter, type SharedModule } from "@/modules/shared/module";
import type { QuotaLimiter } from "@/modules/shared/infra/client/model/quota-limiter";
import type { TenantKeyInfo, TenantKeys } from "@/modules/accounts";
import { buildPersonaModule, type ImageGenerator, type PersonaModule } from "@/modules/persona";
import {
  buildStudioModule,
  CandidateRepoImpl,
  ResultRepoImpl,
  type CandidateRepo,
  type PublicationUsage,
  type ResultRepo,
  type StudioModule,
} from "@/modules/studio";
import { buildTrendsModule, type TrendsModule } from "@/modules/trends";
import { buildIntegrations, type Integrations } from "./integrations";
import type { Runtime } from "./runtime";

export type Container = ReturnType<typeof buildContainer>;

/**
 * How long rows are kept (housekeeping, hourly on both runtimes). Every table that grows is listed here or trimmed on write:
 * trend_post_snapshots (PostRepoImpl.addSnapshot), trend_posts (TrendFetcher.prune). Kept for good: trend_sources, studio_ideas, studio_idea_assets in use,
 * studio_publications and their insights (social_post_metrics where source = 'insights_job'), settings, hashtag_quota (30 per week at most),
 * and the Persona tab's gallery and style presets (persona_media, style_presets: hand-made lists, capped on write by PERSONA_LIMITS).
 */
export const RETENTION_DAYS: {
  logs: number;
  apiCalls: number;
  sourceStats: number;
  analytics: number;
  inbox: number;
} = {
  logs: DbSink.KEEP_DAYS,
  /** Gemini rate limiter: looks back one (Pacific) day at most. */
  apiCalls: 2,
  /** Follower growth shows 7 days. */
  sourceStats: 8,
  analytics: 90,
  /** Other people's comments: kept only as long as they are useful. */
  inbox: 90,
};

/** The tenant a container serves. Everything the container reads or writes belongs to this tenant only. */
export type TenantScope = {
  id: string;
  /** The owner tenant of the single-user app: may use the server's own local tools (see LEGACY_TENANT_ID). */
  legacy: boolean;
  /** The tenant's API keys, for Settings (saving one rebuilds the container). */
  keys: {
    list(): Promise<TenantKeyInfo[]>;
    set(name: string, value: string): Promise<void>;
    remove(name: string): Promise<void>;
    /** Several keys in one transaction (null removes one). */
    update(values: Record<string, string | null>): Promise<void>;
  };
  /** The provider accounts whose webhook events reach this tenant. */
  webhookAccounts: {
    replace(pluginId: string, accountIds: readonly string[], live: boolean): Promise<void>;
    live(): Promise<boolean>;
  };
  /** The tenant's decrypted keys, handed to its plugins (each gets only its own fields). */
  keyValues: TenantKeys;
  /** Plugins the tenant turned off on the Integrations page. */
  disabledPlugins: ReadonlySet<string>;
  /** Turns a plugin on or off (rebuilds the container). */
  setPluginEnabled(pluginId: string, enabled: boolean): Promise<void>;
};

/**
 * Composition root of one tenant, shared by the Mac and Cloudflare: wires modules together for that tenant's
 * config (its own API keys and settings) and data. What differs between runtimes comes in runtime.
 */
export function buildContainer(config: Config, runtime: Runtime, tenant: TenantScope) {
  if (!config.appSecret)
    throw new Error("APP_SECRET is empty: add it to ~/ai-persona/.env (Mac) or run npm run cf:secrets (Cloudflare)");
  const clock: Clock = { now: () => Date.now() };
  const tenantId: string = tenant.id;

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

  const settings: SettingsModule = buildSettingsModule({
    database: runtime.database,
    tenantId,
    config,
    clock,
    onTuningChange: syncTrends,
    tenantKeys: tenant.keys,
    webhookAccounts: tenant.webhookAccounts,
  });
  const quotaLimiter: QuotaLimiter = tenantQuotaLimiter(runtime.database, tenantId, config);
  // Every third-party service is a plugin (server/src/plugins/): built from the tenant's own keys and linked accounts.
  const integrations: Integrations = buildIntegrations({
    keys: tenant.keyValues,
    disabled: tenant.disabledPlugins,
    linkedAccounts: settings.socialOAuthService,
    // The server's Workers AI binding is the operator's own: never offered to other tenants.
    serverImageGenerator: tenant.legacy ? (runtime.imageGenerator ?? null) : null,
    settingsRepo: settings.settingsRepo,
    context: {
      tenantId,
      config: {
        metaGraphVersion: config.meta.version,
        gemini: {
          ...(config.gemini.baseUrl ? { baseUrl: config.gemini.baseUrl } : {}),
          ...(config.gemini.gatewayToken ? { gatewayToken: config.gemini.gatewayToken } : {}),
        },
      },
      quotaLimiter,
      clock,
    },
  });
  const shared: SharedModule = buildSharedModule({
    database: runtime.database,
    mediaStore: new TenantMediaStore(runtime.media, tenantId, tenant.legacy),
    logSinks: runtime.logSinks,
    logSinkRepo: settings.logService,
    quotaLimiter,
    clients: integrations.clients,
  });
  const candidateRepo: CandidateRepo = new CandidateRepoImpl(shared.database, tenantId);
  const resultRepo: ResultRepo = new ResultRepoImpl(shared.database, tenantId);
  const publicationRepo: PublicationRepo = new PublicationRepoImpl(shared.database, tenantId);
  const publicationUsage: PublicationUsage = {
    usedResultIds: (): Promise<Set<string>> => publicationRepo.assetIds(),
    pendingResultIds: (): Promise<Set<string>> => publicationRepo.assetIds({ notStatus: PublicationStatus.PUBLISHED }),
  };
  const trends: TrendsModule = buildTrendsModule({
    database: shared.database,
    tenantId,
    metaClient: shared.metaClient,
    clock: shared.clock,
    trendOptions,
  });
  const imageGenerator: ImageGenerator | null = integrations.clients.imageGenerator;
  const persona: PersonaModule = buildPersonaModule({
    database: shared.database,
    tenantId,
    mediaStore: shared.mediaStore,
    personaProvider: settings.personaRepo,
    clock: shared.clock,
    imageGenerator,
    // A folder on the server's disk: the operator's own pictures, never offered to other tenants.
    folderRefStore: tenant.legacy ? (runtime.personaRefStore ?? null) : null,
  });
  const studio: StudioModule = buildStudioModule({
    database: shared.database,
    tenantId,
    mediaStore: shared.mediaStore,
    geminiClient: shared.geminiClient,
    textModels: config.gemini.textModels,
    personaProvider: settings.personaRepo,
    postRepo: trends.postRepo,
    postRefresher: trends.trendFetchService,
    publicationUsage,
    clock: shared.clock,
    candidateRepo,
    resultRepo,
    personaRenderService: persona.personaRenderService,
    personaLibraryService: persona.personaLibraryService,
  });
  const publishing: PublishingModule = buildPublishingModule({
    database: shared.database,
    tenantId,
    mediaStore: shared.mediaStore,
    metaClient: shared.metaClient,
    pageId: config.meta.pageId,
    aiWriter: studio.aiWriter,
    personaProvider: settings.personaRepo,
    postRepo: trends.postRepo,
    candidateRepo,
    resultRepo,
    clock: shared.clock,
    publicationRepo,
  });

  const { inboxService }: InboxModule = buildInboxModule({
    database: shared.database,
    tenantId,
    channels: integrations.clients.inboxChannels,
    geminiClient: shared.geminiClient,
    textModels: config.gemini.textModels,
    personaProvider: settings.personaRepo,
    clock: shared.clock,
  });

  const systemStatusService: SystemStatusService = new SystemStatusService(shared);
  const analyticsRepo: AnalyticsRepo = new AnalyticsRepo(shared.database, tenantId);
  const analyticsService: AnalyticsService = new AnalyticsService(
    new AnalyticsClient(shared.metaClient, config.meta.pageId, shared.youtubeClient, shared.tiktokClient),
    analyticsRepo,
    shared.clock,
    RETENTION_DAYS.analytics,
  );

  async function scheduledAnalytics(): Promise<AnalyticsPlatform[]> {
    const tiktok: boolean = await shared.tiktokClient.configured().catch(() => false);
    const youtube: boolean = await shared.youtubeClient.ready().catch(() => false);
    return analyticsPlatforms.filter((platform) => {
      if (platform === "tiktok") return tiktok;
      if (platform === "youtube") return youtube;
      return true;
    });
  }

  /** Hourly on both runtimes, per tenant: old trend posts, discarded Flow images (all images past mediaMaxAgeDays on KV), rows past RETENTION_DAYS. The app log is pruned for all tenants at once (platform housekeeping). */
  async function housekeeping(): Promise<void> {
    const ago: (days: number) => number = (days: number) => shared.clock.now() - days * DAY;
    await trends.trendFetchService.prune();
    await studio.cleanupService.discardedImages(shared.log);
    if (runtime.mediaMaxAgeDays !== null) {
      await studio.cleanupService.staleImages(runtime.mediaMaxAgeDays, shared.log);
    }
    await shared.quotaLimiter.prune(ago(RETENTION_DAYS.apiCalls));
    await trends.trendStatsService.pruneSourceStats(ago(RETENTION_DAYS.sourceStats));
    await analyticsRepo.prune(ago(RETENTION_DAYS.analytics));
    await inboxService.prune(ago(RETENTION_DAYS.inbox));
  }

  return {
    tenantId,
    /** The owner account runs the service: it alone sees server setup details and the local tools. */
    operator: tenant.legacy,
    runtime: runtime.name,
    config,
    log: shared.log,
    tenantKeys: tenant.keys,
    integrations,
    setPluginEnabled: tenant.setPluginEnabled,
    metaClient: shared.metaClient,
    youtubeClient: shared.youtubeClient,
    tiktokClient: shared.tiktokClient,
    socialOAuthService: settings.socialOAuthService,
    tuningService: settings.tuningService,
    personaRepo: settings.personaRepo,
    personaLibraryService: persona.personaLibraryService,
    personaRenderService: persona.personaRenderService,
    logService: settings.logService,
    systemStatusService,
    sourcesService: trends.sourcesService,
    trendFetchService: trends.trendFetchService,
    trendsService: trends.trendsService,
    trendStatsService: trends.trendStatsService,
    candidatesService: studio.candidatesService,
    postsService: publishing.postsService,
    publishingService: publishing.publishingService,
    insightsService: publishing.insightsService,
    analyticsService,
    inboxService,
    inboxLive: tenant.webhookAccounts.live,
    scheduledAnalytics,
    /** Hourly on both runtimes: renews linked OAuth tokens before they expire (see SocialOAuth.keepAlive). */
    refreshConnections: (): Promise<void> =>
      settings.socialOAuthService.keepAlive(shared.log, (provider) => !tenant.disabledPlugins.has(provider)),
    // Local-only tools of the operator: never offered to other tenants.
    watermark: tenant.legacy ? (runtime.watermark?.(shared.log, config.gemini.apiKey) ?? null) : null,
    housekeeping,
  };
}
