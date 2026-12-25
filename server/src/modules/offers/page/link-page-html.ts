import { html, raw } from "hono/html";
import { needsDisclosure } from "@/modules/offers/domain/service/offer-disclosure";
import { OfferKind } from "@/modules/offers/domain/valueobject/offer-kind";
import type { PublicLinkPage } from "@/modules/offers/domain/valueobject/public-link-page";

type PageText = {
  lang: string;
  ai: string;
  affiliate: string;
  sponsored: string;
  code: string;
  empty: string;
  earns: string;
  privacy: string;
  missing: string;
};

const ENGLISH: PageText = {
  lang: "en",
  ai: "AI-generated character",
  affiliate: "Affiliate link",
  sponsored: "Ad",
  code: "Code",
  empty: "Nothing here yet.",
  earns: "Links marked as ad or affiliate link are advertising: this page earns money when you buy through them.",
  privacy: "Privacy",
  missing: "This page does not exist.",
};

const VIETNAMESE: PageText = {
  lang: "vi",
  ai: "Nhân vật do AI tạo ra",
  affiliate: "Link tiếp thị liên kết",
  sponsored: "Quảng cáo",
  code: "Mã",
  empty: "Chưa có gì ở đây.",
  earns:
    "Link ghi quảng cáo hoặc tiếp thị liên kết là quảng cáo: trang này nhận tiền khi bạn mua hàng qua các link đó.",
  privacy: "Quyền riêng tư",
  missing: "Trang này không tồn tại.",
};

/** The visitor's first language decides; everything but Vietnamese gets English. */
function textFor(acceptLanguage: string | undefined): PageText {
  return /^\s*vi\b/i.test(acceptLanguage ?? "") ? VIETNAMESE : ENGLISH;
}

type Html = ReturnType<typeof html>;

function documentOf(text: PageText, title: string, body: Html): Html {
  return html`${raw("<!doctype html>")}
    <html lang="${text.lang}">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="robots" content="noindex" />
        <title>${title}</title>
        <link rel="stylesheet" href="/p/assets/page.css" />
        <script src="/p/assets/page.js" defer></script>
      </head>
      <body>
        ${body}
      </body>
    </html>`;
}

function kindLabel(kind: OfferKind, text: PageText): string {
  if (kind === OfferKind.OWN) return "";
  return kind === OfferKind.SPONSORED ? text.sponsored : text.affiliate;
}

/** The public page. Every value is escaped by html``; the addresses were checked to be https when they were saved. */
export function linkPageHtml(page: PublicLinkPage, acceptLanguage: string | undefined): Html {
  const text: PageText = textFor(acceptLanguage);
  const earns: boolean = page.offers.some(needsDisclosure);
  return documentOf(
    text,
    page.title,
    html`<main data-count="/api/links/${page.handle}/count">
      <header>
        <div class="avatar" aria-hidden="true">${[...page.title][0]?.toUpperCase() ?? ""}</div>
        <h1>${page.title}</h1>
        ${page.bio ? html`<p class="bio">${page.bio}</p>` : ""}
        <span class="ai">${text.ai}</span>
      </header>
      ${page.offers.length === 0 ? html`<p class="empty">${text.empty}</p>` : ""}
      <ul>
        ${page.offers.map((offer) => {
          const kind: string = kindLabel(offer.kind, text);
          return html`<li>
            <a
              class="offer"
              href="${offer.url}"
              target="_blank"
              rel="noopener sponsored nofollow"
              data-offer="${offer.id}"
            >
              <span class="name">${offer.title}${kind ? html` <span class="kind">${kind}</span>` : ""}</span>
              ${offer.details ? html`<span class="details">${offer.details}</span>` : ""}
              ${offer.code ? html`<span class="code">${text.code}: <b>${offer.code}</b></span>` : ""}
              <span class="site">${new URL(offer.url).hostname.replace(/^www\./, "")} ↗</span>
            </a>
          </li>`;
        })}
      </ul>
      <footer>
        ${earns ? html`<p>${text.earns}</p>` : ""}
        <a href="/privacy-policy/">${text.privacy}</a>
      </footer>
    </main>`,
  );
}

export function missingLinkPageHtml(acceptLanguage: string | undefined): Html {
  const text: PageText = textFor(acceptLanguage);
  return documentOf(text, text.missing, html`<main><p class="empty">${text.missing}</p></main>`);
}
