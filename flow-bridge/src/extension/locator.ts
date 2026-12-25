import { queryDeep } from "./deep-query.ts";
import type { Locator } from "./recipe.ts";

const CONTROLS =
  'button, a[href], input, textarea, select, label, [contenteditable="true"], [role="button"], [role="tab"], [role="option"], [role="menuitem"], [role="menuitemradio"], [role="radio"], [role="switch"], [role="combobox"], [role="textbox"]';

const clean = (text: string | null | undefined): string => (text ?? "").replace(/\s+/g, " ").trim().slice(0, 80);

export function isTextBox(element: Element): boolean {
  return (
    element instanceof HTMLTextAreaElement ||
    (element instanceof HTMLInputElement && ["text", "search", ""].includes(element.type)) ||
    element.getAttribute("contenteditable") === "true"
  );
}

/** The control around the clicked spot: a click usually lands on an icon or a text inside it. */
export function controlOf(target: EventTarget | null): Element | null {
  return target instanceof Element ? target.closest(CONTROLS) : null;
}

function labelOf(element: Element): string {
  const said = clean(
    element.getAttribute("aria-label") ||
      element.getAttribute("placeholder") ||
      element.getAttribute("data-placeholder"),
  );
  // The text of a prompt box is the prompt, which is different every time.
  if (said || isTextBox(element) || element instanceof HTMLInputElement) return said;
  return clean(element.textContent);
}

function alike(root: ParentNode, { tag, role, label }: Pick<Locator, "tag" | "role" | "label">): Element[] {
  return queryDeep(root, tag).filter(
    (element) => (element.getAttribute("role") ?? "") === role && labelOf(element) === label,
  );
}

export function locate(element: Element, root: ParentNode = document): Locator {
  const type = element instanceof HTMLInputElement ? `[type="${element.type}"]` : "";
  const same = {
    tag: element.tagName.toLowerCase() + type,
    role: element.getAttribute("role") ?? "",
    label: labelOf(element),
  };
  const nth = Math.max(0, alike(root, same).filter(isShown).indexOf(element));
  const kind = element.getAttribute("aria-haspopup");
  if (!kind || kind === "false") return { ...same, nth };
  return { ...same, nth, menu: { kind, nth: Math.max(0, menuButtons(root, same.tag, kind).indexOf(element)) } };
}

function menuButtons(root: ParentNode, tag: string, kind: string): Element[] {
  return queryDeep(root, `${tag}[aria-haspopup="${kind}"]`).filter(isShown);
}

export function isShown(element: Element): boolean {
  // A file input is nearly always hidden behind a button.
  if (element instanceof HTMLInputElement && element.type === "file") return true;
  return element.checkVisibility?.({ visibilityProperty: true, opacityProperty: true }) ?? true;
}

function isEnabled(element: Element): boolean {
  return !element.matches(":disabled") && element.getAttribute("aria-disabled") !== "true";
}

/** The control a recording means, once it is shown and can be used; null until then. */
export function findControl(locator: Locator, root: ParentNode = document): Element | null {
  const found = alike(root, locator).filter(isShown);
  // Never a guess: with fewer look-alikes than when it was recorded, the page is not the same. Only a menu is also
  // found by its place, because opening the wrong one starts nothing.
  const { menu, tag, nth } = locator;
  const element = found[nth] ?? (menu && !found.length ? menuButtons(root, tag, menu.kind)[menu.nth] : null) ?? null;
  return element && isEnabled(element) ? element : null;
}
