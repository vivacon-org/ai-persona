import type { Clock } from "@/modules/shared/domain/port/clock";
import type { Log } from "@/modules/shared/domain/port/logger";
import type { Database } from "@/modules/shared/infra/persistence/model/database";
import type { Mailer } from "./domain/port/mailer";
import type { PersonaIntegrationRepo } from "./domain/port/persona-integration-repo";
import type { PersonaRepo } from "./domain/port/persona-repo";
import type { AuthCrypto } from "./domain/port/auth-crypto";
import type { SecretCipher } from "./domain/port/secret-cipher";
import { AccountService } from "./domain/service/account-service";
import { ThrottleService } from "./domain/service/throttle-service";
import { TwoFactorService } from "./domain/service/two-factor-service";
import { PersonasService } from "./domain/service/personas-service";
import { PersonaKeyService } from "./domain/service/persona-key-service";
import { LoginChallengeRepoImpl } from "./infra/persistence/login-challenge-repo-impl";
import { ThrottleRepoImpl } from "./infra/persistence/throttle-repo-impl";
import { TwoFactorRepoImpl } from "./infra/persistence/two-factor-repo-impl";
import { PasswordResetRepoImpl } from "./infra/persistence/password-reset-repo-impl";
import { SessionRepoImpl } from "./infra/persistence/session-repo-impl";
import type { PersonaKeyDef } from "./domain/valueobject/persona-key-def";
import { WebhookAccountRepoImpl } from "./infra/persistence/webhook-account-repo-impl";
import type { WebhookAccountRepo } from "./domain/port/webhook-account-repo";
import { PersonaIntegrationRepoImpl } from "./infra/persistence/persona-integration-repo-impl";
import { PersonaKeyRepoImpl } from "./infra/persistence/persona-key-repo-impl";
import { PersonaRepoImpl } from "./infra/persistence/persona-repo-impl";
import { UserRepoImpl } from "./infra/persistence/user-repo-impl";
import { AesSecretCipher } from "./infra/security/aes-secret-cipher";
import { TotpCodes } from "./infra/security/totp-codes";
import { WebAuthCrypto } from "./infra/security/web-auth-crypto";

export type AccountsModule = {
  accountService: AccountService;
  personasService: PersonasService;
  personaKeyService: PersonaKeyService;
  /** For routes outside this module that a stranger can call to cost something. */
  throttleService: ThrottleService;
  personaRepo: PersonaRepo;
  personaIntegrationRepo: PersonaIntegrationRepo;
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
  /** The keys a persona may store: every plugin's credential fields (plugins/registry.ts). */
  keyDefs: readonly PersonaKeyDef[];
};

/** Wires accounts: personas, users, sessions, login protection, two-factor login, password resets and each persona's encrypted API keys. */
export function buildAccountsModule(deps: AccountsModuleDeps): AccountsModule {
  const authCrypto: AuthCrypto = new WebAuthCrypto(deps.appSecret, deps.passwordRounds);
  const secretCipher: SecretCipher = new AesSecretCipher(deps.appSecret);
  const personaRepo: PersonaRepo = new PersonaRepoImpl(deps.database);
  const personaKeyService: PersonaKeyService = new PersonaKeyService(
    new PersonaKeyRepoImpl(deps.database),
    personaRepo,
    secretCipher,
    deps.clock,
    deps.log,
    deps.keyDefs,
  );
  const throttleService: ThrottleService = new ThrottleService(
    new ThrottleRepoImpl(deps.database),
    authCrypto,
    deps.clock,
    deps.log,
  );
  return {
    accountService: new AccountService({
      userRepo: new UserRepoImpl(deps.database),
      sessionRepo: new SessionRepoImpl(deps.database),
      passwordResetRepo: new PasswordResetRepoImpl(deps.database),
      loginChallengeRepo: new LoginChallengeRepoImpl(deps.database),
      throttleService,
      twoFactorService: new TwoFactorService(
        new TwoFactorRepoImpl(deps.database),
        new TotpCodes(),
        secretCipher,
        authCrypto,
        deps.clock,
      ),
      authCrypto,
      mailer: deps.mailer,
      clock: deps.clock,
      log: deps.log,
      signupOpen: deps.signupOpen,
    }),
    personasService: new PersonasService(personaRepo, personaKeyService, authCrypto, deps.clock),
    personaKeyService,
    throttleService,
    personaRepo,
    personaIntegrationRepo: new PersonaIntegrationRepoImpl(deps.database),
    webhookAccountRepo: new WebhookAccountRepoImpl(deps.database),
  };
}
