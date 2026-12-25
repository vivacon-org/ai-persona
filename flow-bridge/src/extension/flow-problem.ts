import { queryDeep } from "./deep-query.ts";
import { isShown } from "./locator.ts";

/** Flow wants a person to look: the bridge stops everything. It never tries to get past this. */
export class NeedsPerson extends Error {}

const NOTICES = '[role="alert"], [role="status"], [role="alertdialog"], [data-sonner-toast]';
const PERSON =
  /unusual activity|suspicious|not a robot|you(?:'|’)re human|captcha|sign in|log in|suspended|hoạt động bất thường|đăng nhập/i;
const REFUSED =
  /polic(?:y|ies)|violat|not allowed|can(?:'|’)t (?:generate|create|make)|could(?: not|n(?:'|’)t) (?:generate|create|make)|failed|went wrong|out of credits|not enough credits|chính sách|không thể tạo|thất bại/i;

const shownNotices = (page: Document): string[] =>
  queryDeep(page, NOTICES)
    .filter(isShown)
    .map((notice) => (notice.textContent ?? "").replace(/\s+/g, " ").trim())
    .filter(Boolean);

/** Watches Flow's own messages. Those that were there before the job started say nothing about it. */
export class FlowNotices {
  private readonly before: ReadonlySet<string>;
  private readonly page: Document;

  constructor(page: Document) {
    this.page = page;
    this.before = new Set(shownNotices(page));
  }

  /** Throws when a check for humans is on the page, whenever it came. */
  static requireNoCheck(page: Document): void {
    const challenge = queryDeep(page, 'iframe[src*="recaptcha"][src*="bframe"]').some(isShown);
    const notice = shownNotices(page).find((text) => PERSON.test(text));
    if (challenge || notice) throw new NeedsPerson(notice?.slice(0, 200) ?? "Flow asks whether you are human.");
  }

  check(): void {
    FlowNotices.requireNoCheck(this.page);
    const refusal = shownNotices(this.page).find((text) => !this.before.has(text) && REFUSED.test(text));
    if (refusal) throw new Error(`Flow said: ${refusal.slice(0, 200)}`);
  }
}
