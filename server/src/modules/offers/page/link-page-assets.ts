/** Style and script of the public page. Own files, because the content security policy allows nothing inline. */
export const LINK_PAGE_CSS = `:root {
  color-scheme: light dark;
  --bg: #faf7f5; --card: #fff; --text: #221c1a; --muted: #6f6460; --line: #e9e1dc; --accent: #a83c5b;
}
@media (prefers-color-scheme: dark) {
  :root { --bg: #171314; --card: #221c1e; --text: #f6efed; --muted: #b3a6a3; --line: #372e30; --accent: #f08aa6; }
}
* { box-sizing: border-box; }
body {
  margin: 0; background: var(--bg); color: var(--text);
  font: 16px/1.5 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
}
main { max-width: 480px; margin: 0 auto; padding: 40px 16px 32px; }
header { text-align: center; margin-bottom: 24px; }
.avatar {
  width: 72px; height: 72px; margin: 0 auto 12px; border-radius: 50%; display: grid; place-items: center;
  background: var(--accent); color: var(--bg); font-size: 30px; font-weight: 700;
}
h1 { margin: 0; font-size: 24px; line-height: 1.25; overflow-wrap: anywhere; }
.bio { margin: 8px 0 0; color: var(--muted); white-space: pre-line; overflow-wrap: anywhere; }
.ai { display: inline-block; margin-top: 12px; padding: 2px 10px; border: 1px solid var(--line); border-radius: 99px; font-size: 13px; color: var(--muted); }
ul { list-style: none; margin: 0; padding: 0; display: grid; gap: 12px; }
a.offer {
  display: block; padding: 16px; border: 1px solid var(--line); border-radius: 14px; background: var(--card);
  color: inherit; text-decoration: none; overflow-wrap: anywhere;
}
a.offer:hover { border-color: var(--accent); }
a.offer:focus-visible { outline: 3px solid var(--accent); outline-offset: 2px; }
.name { display: flex; justify-content: space-between; gap: 12px; font-weight: 650; }
.kind { flex: none; align-self: start; font-size: 12px; font-weight: 500; color: var(--muted); }
.details { display: block; margin-top: 4px; color: var(--muted); }
.code { display: inline-block; margin-top: 10px; padding: 2px 10px; border: 1px dashed var(--accent); border-radius: 8px; font-size: 14px; }
.site { display: block; margin-top: 8px; font-size: 13px; color: var(--accent); }
.empty, footer { text-align: center; color: var(--muted); }
footer { margin-top: 28px; font-size: 13px; }
footer a { color: inherit; }
`;

/** Counts a view, and a click on an offer. No cookies, nothing about the visitor. Links work without it. */
export const LINK_PAGE_JS = `(() => {
  const page = document.querySelector("[data-count]");
  if (!page) return;
  const count = (offer) =>
    navigator.sendBeacon(page.dataset.count + (offer ? "?offer=" + encodeURIComponent(offer) : ""));
  count("");
  const clicked = (event) => {
    if (event.type === "auxclick" && event.button !== 1) return;
    const link = event.target.closest("a[data-offer]");
    if (link) count(link.dataset.offer);
  };
  addEventListener("click", clicked);
  addEventListener("auxclick", clicked);
})();
`;
