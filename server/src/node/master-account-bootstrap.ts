import type { Platform } from "@/app/platform";
import type { Log } from "@/modules/shared/domain/port/logger";
import { errorMessage } from "@/modules/shared/domain/util/error-message";

/** Gives the owner account (the single-user app's data) its login from INIT_ACCOUNT_EMAIL / INIT_ACCOUNT_PASSWORD when it has none yet. */
export async function bootstrapMasterAccount(
  accountService: Platform["accountService"],
  env: { INIT_ACCOUNT_EMAIL?: string; INIT_ACCOUNT_PASSWORD?: string },
  log: Log,
): Promise<void> {
  const email: string | undefined = env.INIT_ACCOUNT_EMAIL?.trim();
  const password: string | undefined = env.INIT_ACCOUNT_PASSWORD?.trim();
  if (!email || !password || (await accountService.ownerEmail())) return;
  try {
    await accountService.setOwnerAccount(email, password);
    log.info(`Initialized master account for ${email.toLowerCase()}`);
  } catch (error) {
    log.error(`Failed to initialize master account: ${errorMessage(error)}`);
  }
}
