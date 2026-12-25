import { buildContainer, type Container } from "@/app/build";
import type { Platform } from "@/app/platform";
import type { Runtime } from "@/app/runtime";
import { buildAccountsModule, type AccountsModule } from "@/modules/accounts";
import { buildPublicLinkPages } from "@/modules/offers";
import type { Config } from "@/modules/shared/domain/valueobject/config";
import { keysFromConfig, MemoryMailer, ownerScope } from "./helpers";
import { pluginKeyDefs } from "@/plugins/registry";

const platforms: WeakMap<Container, Platform> = new WeakMap();

/**
 * A platform around one container (every session resolves to it), with real accounts on the runtime's database.
 * For tests of the persona API through the real app: login, sessions and the persona dispatch.
 */
export function platformAround(
  container: Container,
  runtime: Runtime,
  mailer: MemoryMailer = new MemoryMailer(),
): Platform {
  const accounts: AccountsModule = buildAccountsModule({
    database: runtime.database,
    clock: { now: () => Date.now() },
    log: container.log,
    mailer,
    appSecret: container.config.appSecret,
    passwordRounds: runtime.passwordRounds,
    signupOpen: container.config.signupOpen,
    keyDefs: pluginKeyDefs(),
  });
  const platform: Platform = {
    runtime: runtime.name,
    clientIp: runtime.clientIp ?? (() => null),
    requestLimiter: runtime.requestLimiter ?? null,
    userRequestLimiter: runtime.userRequestLimiter ?? null,
    config: container.config,
    plugins: container.integrations.plugins,
    log: container.log,
    accountService: accounts.accountService,
    personasService: accounts.personasService,
    personaKeyService: accounts.personaKeyService,
    throttleService: accounts.throttleService,
    publicLinkPageService: buildPublicLinkPages(runtime.database, { now: () => Date.now() }),
    personaIds: async () => [container.personaId],
    personaContainer: async () => container,
    invalidate: () => undefined,
    onSignup: async () => undefined,
    onNewPersona: async () => undefined,
    onPersonaDeleted: async () => undefined,
    pendingPosts: async () => ({ scheduled: 0, publishing: 0 }),
    receiveWebhook: async () => undefined,
    browserWorker: async () => null,
    personasWithDuePublications: async () => [],
    housekeeping: async () => undefined,
    healthCheck: async () => {
      await runtime.database.get("SELECT 1");
    },
    flush: async () => undefined,
  };
  platforms.set(container, platform);
  return platform;
}

/** buildContainer for the owner persona, with a platform around it (see testPlatform). */
export function testContainer(config: Config, runtime: Runtime): Container {
  const container: Container = buildContainer(config, runtime, ownerScope("owner", true, keysFromConfig(config)));
  platformAround(container, runtime);
  return container;
}

/** The platform made around a container by testContainer or platformAround. */
export function testPlatform(container: Container): Platform {
  const platform: Platform | undefined = platforms.get(container);
  if (!platform) throw new Error("No test platform: build the container with testContainer()");
  return platform;
}

/** Makes the owner account and returns a session cookie for it. */
export async function ownerCookie(
  container: Container,
  email: string = "owner@example.com",
  password: string = "correct horse",
): Promise<string> {
  const { accountService } = testPlatform(container);
  if (!(await accountService.ownerEmail())) await accountService.setOwnerAccount(email, password);
  return "aip_session=" + (await accountService.login(email, password)).session!.token;
}
