export { buildAccountsModule, type AccountsModule, type AccountsModuleDeps } from "./module";
export { accountRoutes, sessionOf, type AccountRoutesDeps } from "./routes";
export { AccountService, normalizeEmail } from "./domain/service/account-service";
export { TenantKeyService } from "./domain/service/tenant-key-service";
export type { Mailer } from "./domain/port/mailer";
export type { TenantRepo } from "./domain/port/tenant-repo";
export type { MailMessage } from "./domain/valueobject/mail-message";
export type { SessionInfo } from "./domain/valueobject/session-info";
export type { TenantKeys } from "./domain/valueobject/tenant-keys";
export type { TenantKeyInfo } from "./domain/valueobject/tenant-key-info";
export {
  TENANT_KEY_DEFS,
  isTenantKeyName,
  type TenantKeyDef,
  type TenantKeyGroup,
  type TenantKeyName,
} from "./domain/valueobject/tenant-key-def";
export { LEGACY_TENANT_ID, LEGACY_USER_ID } from "./domain/valueobject/legacy-tenant";
export { SESSION_COOKIE, SESSION_DAYS } from "./domain/valueobject/session-settings";
export { LogMailer } from "./infra/mail/log-mailer";
export { ResendMailer } from "./infra/mail/resend-mailer";
