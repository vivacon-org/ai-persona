export type BarButton = { label: string; run: () => void };

/** A small bar in the corner of Flow that says what the extension is doing. */
export class StatusBar {
  private readonly host: HTMLElement;
  private readonly root: ShadowRoot;
  private readonly page: Document;

  constructor(page: Document) {
    this.page = page;
    this.host = page.createElement("div");
    this.host.style.cssText = "position:fixed;left:16px;bottom:16px;z-index:2147483647";
    this.root = this.host.attachShadow({ mode: "closed" });
  }

  show(message: string, buttons: readonly BarButton[] = []): void {
    const box = this.page.createElement("div");
    box.style.cssText =
      "display:flex;gap:8px;align-items:center;max-width:420px;padding:10px 14px;border-radius:10px;background:#1f2933;color:#fff;font:13px/1.4 system-ui;box-shadow:0 4px 16px #0006";
    const text = this.page.createElement("span");
    text.textContent = `Flow bridge: ${message}`;
    box.append(text);
    for (const { label, run } of buttons) {
      const button = this.page.createElement("button");
      button.textContent = label;
      button.style.cssText = "padding:4px 10px;border:0;border-radius:6px;font:inherit;cursor:pointer";
      button.addEventListener("click", run);
      box.append(button);
    }
    this.root.replaceChildren(box);
    if (!this.host.isConnected) this.page.body.append(this.host);
  }

  hide(): void {
    this.host.remove();
  }

  contains(target: EventTarget | null): boolean {
    return target instanceof Node && this.host.contains(target);
  }
}
