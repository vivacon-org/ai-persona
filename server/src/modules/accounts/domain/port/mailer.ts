import type { MailMessage } from "@/modules/accounts/domain/valueobject/mail-message";

/** Sends account emails (password reset). */
export interface Mailer {
  send(message: MailMessage): Promise<void>;
}
