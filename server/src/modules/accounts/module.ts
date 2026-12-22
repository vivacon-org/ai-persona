import type { Clock } from "@/modules/shared/domain/port/clock";
import type { Log } from "@/modules/shared/domain/port/logger";
import type { Database } from "@/modules/shared/infra/persistence/model/database";
import type { Mailer } from "./domain/port/mailer";
import type { TenantIntegrationRepo } from "./domain/port/tenant-integration-repo";
import type { TenantRepo } from "./domain/port/tenant-repo";
import { AccountService } from "./domain/service/account-service";
import { PersonasService } from "./domain/service/personas-service";
import { TenantKeyService } from "./domain/service/tenant-key-service";
import { PasswordResetRepoImpl } from "./infra/persistence/password-reset-repo-impl";
import { SessionRepoImpl } from "./infra/persistence/session-repo-impl";
import type { TenantKeyDef } from "./domain/valueobject/tenant-key-def";
import { WebhookAccountRepoImpl } from "./infra/persistence/webhook-account-repo-impl";
import type { WebhookAccountRepo } from "./domain/port/webhook-account-repo";
import { TenantIntegrationRepoImpl } from "./infra/persistence/tenant-integration-repo-impl";
import { TenantKeyRepoImpl } from "./infra/persistence/tenant-key-repo-impl";
import { TenantRepoImpl } from "./infra/persistence/tenant-repo-impl";
import { UserRepoImpl } from "./infra/persistence/user-repo-impl";
import { AesSecretCipher } from "./infra/security/aes-secret-cipher";
import { WebAuthCrypto } from "./infra/security/web-auth-crypto";

export type AccountsModule = {
  accountService: AccountService;
  personasService: PersonasService;
  tenantKeyService: TenantKeyService;
  tenantRepo: TenantRepo;
  tenantIntegrationRepo: TenantIntegrationRepo;
  webhookAccountRepo: WebhookAccountRepo;
};

export type AccountsModuleDeps = {
  database: Database;
  clock: Clock;
  log: Log;
  mailer: Mailer;
  /** Injected at runtime, never stored: peppers password hashes and keys the API key encryption. */
  appSecret: string;
  /** Password hashing cost for this runtime. */
  passwordRounds: number;
  signupOpen: boolean;
  /** The keys a tenant may store: every plugin's credential fields (plugins/registry.ts). */
  keyDefs: readonly TenantKeyDef[];
};

/** Wires accounts: tenants, users, sessions, password resets and each tenant's encrypted API keys. */
export function buildAccountsModule(deps: AccountsModuleDeps): AccountsModule {
  const authCrypto: WebAuthCrypto = new WebAuthCrypto(deps.appSecret, deps.passwordRounds);
  const tenantRepo: TenantRepo = new TenantRepoImpl(deps.database);
  const tenantKeyService: TenantKeyService = new TenantKeyService(
    new TenantKeyRepoImpl(deps.database),
    tenantRepo,
    new AesSecretCipher(deps.appSecret),
    deps.clock,
    deps.log,
    deps.keyDefs,
  );
  return {
    accountService: new AccountService({
      userRepo: new UserRepoImpl(deps.database),
      sessionRepo: new SessionRepoImpl(deps.database),
      passwordResetRepo: new PasswordResetRepoImpl(deps.database),
      authCrypto,
      mailer: deps.mailer,
      clock: deps.clock,
      log: deps.log,
      signupOpen: deps.signupOpen,
    }),
    personasService: new PersonasService(tenantRepo, tenantKeyService, authCrypto, deps.clock),
    tenantKeyService,
    tenantRepo,
    tenantIntegrationRepo: new TenantIntegrationRepoImpl(deps.database),
    webhookAccountRepo: new WebhookAccountRepoImpl(deps.database),
  };
}
