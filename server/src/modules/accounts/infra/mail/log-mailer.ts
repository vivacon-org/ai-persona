import type { Log } from "@/modules/shared/domain/port/logger";
import type { Mailer } from "@/modules/accounts/domain/port/mailer";
import type { MailMessage } from "@/modules/accounts/domain/valueobject/mail-message";

/**
 * No mail provider configured (local use): the email goes to the server log (console / Workers Logs), where only the
 * operator can read it. Never to the database log, which personas can read. A public server sends no reset links this way
 * (accounts/routes.ts): whoever reads its log could take over an account.
 */
export class LogMailer implements Mailer {
  readonly delivers: boolean = false;
  constructor(private consoleLog: Log) {}
  async send(message: MailMessage): Promise<void> {
    this.consoleLog.warn(
      `Email (no mail provider set: RESEND_API_KEY) to ${message.to}: ${message.subject}\n${message.text}`,
    );
  }
}
