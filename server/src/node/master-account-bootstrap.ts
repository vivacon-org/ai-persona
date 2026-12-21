import type { Container } from "@/app/container";
import type { Log } from "@/modules/shared/domain/port/logger";
import { errorMessage } from "@/modules/shared/domain/util/error-message";

/** Creates the master account from INIT_ACCOUNT_EMAIL / INIT_ACCOUNT_PASSWORD when none exists yet. */
export async function bootstrapMasterAccount(
  authService: Container["authService"],
  env: { INIT_ACCOUNT_EMAIL?: string; INIT_ACCOUNT_PASSWORD?: string },
  log: Log,
): Promise<void> {
  const email: string | undefined = env.INIT_ACCOUNT_EMAIL?.trim();
  const password: string | undefined = env.INIT_ACCOUNT_PASSWORD?.trim();
  if (!email || !password || (await authService.email())) return;
  try {
    await authService.setAccount(email, password);
    log.info(`Initialized master account for ${email.toLowerCase()}`);
  } catch (error) {
    log.error(`Failed to initialize master account: ${errorMessage(error)}`);
  }
}
