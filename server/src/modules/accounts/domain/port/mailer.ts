import type { MailMessage } from "@/modules/accounts/domain/valueobject/mail-message";

/** Sends account emails (password reset). */
export interface Mailer {
  /** False: no mail provider is set, and messages only go to the server's log. */
  readonly delivers: boolean;
  send(message: MailMessage): Promise<void>;
}
