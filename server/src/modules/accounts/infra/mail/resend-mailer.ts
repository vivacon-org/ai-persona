import type { Mailer } from "@/modules/accounts/domain/port/mailer";
import type { MailMessage } from "@/modules/accounts/domain/valueobject/mail-message";

/** Sends email through the Resend HTTP API (RESEND_API_KEY and MAIL_FROM: the operator's account, not a persona's). */
export class ResendMailer implements Mailer {
  readonly delivers: boolean = true;
  constructor(
    private apiKey: string,
    private from: string,
    private http: (url: string, init: RequestInit) => Promise<Response> = (url, init) => fetch(url, init),
  ) {}
  async send(message: MailMessage): Promise<void> {
    const response: Response = await this.http("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${this.apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: this.from, to: [message.to], subject: message.subject, text: message.text }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) throw new Error(`Mail provider answered HTTP ${response.status}`);
  }
}
