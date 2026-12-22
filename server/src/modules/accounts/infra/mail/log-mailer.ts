import type { Log } from "@/modules/shared/domain/port/logger";
import type { Mailer } from "@/modules/accounts/domain/port/mailer";
import type { MailMessage } from "@/modules/accounts/domain/valueobject/mail-message";

/**
 * No mail provider configured (local use): the email goes to the server log (console / Workers Logs), where only the
 * operator can read it. Never to the database log, which personas can read.
 */
export class LogMailer implements Mailer {
  constructor(private consoleLog: Log) {}
  async send(message: MailMessage): Promise<void> {
    this.consoleLog.warn(
      `Email (no mail provider set: RESEND_API_KEY) to ${message.to}: ${message.subject}\n${message.text}`,
    );
  }
}
