import { targetOf } from "./deep-query.ts";
import { controlOf, isTextBox, locate } from "./locator.ts";
import type { Step } from "./recipe.ts";
import { notTheResult } from "./result-watcher.ts";

const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/** Writes down what the user does in Flow, one time, by hand. It keeps no text that was typed and no file. */
export class Recorder {
  private readonly steps: Step[] = [];
  private shown: Promise<ReadonlySet<string>> = Promise.resolve(new Set<string>());
  private readonly page: Document;
  private readonly ignore: (target: EventTarget | null) => boolean;

  constructor(page: Document, ignore: (target: EventTarget | null) => boolean) {
    this.page = page;
    this.ignore = ignore;
  }

  start(): void {
    for (const [type, listener] of this.listeners()) this.page.addEventListener(type, listener, true);
  }

  stop(): Step[] {
    for (const [type, listener] of this.listeners()) this.page.removeEventListener(type, listener, true);
    return [...this.steps];
  }

  /** What was there when the work was started by the last click: anything else after it is the result. */
  get shownBefore(): Promise<ReadonlySet<string>> {
    return this.shown;
  }

  private listeners(): [string, (event: Event) => void][] {
    return [
      ["click", this.onClick],
      ["input", this.onInput],
      ["change", this.onChange],
      ["drop", this.onDrop],
      ["paste", this.onPaste],
    ];
  }

  private readonly onClick = (event: Event): void => {
    const control = controlOf(targetOf(event));
    // Clicks made by the page itself (a button that opens a hidden file input) come back on replay without help.
    if (!event.isTrusted && control instanceof HTMLInputElement && control.type === "file") return;
    if (!control || this.ignore(event.target) || isTextBox(control)) return;
    this.steps.push({ type: "click", target: locate(control, this.page) });
    const picturesAdded = this.steps.some((step) => step.type === "files");
    this.shown = notTheResult(this.page, picturesAdded, wait);
  };

  private readonly onInput = (event: Event): void => {
    this.onChange(event); // "change" never leaves a web component, "input" does
    const box = controlOf(targetOf(event));
    if (!box || this.ignore(event.target) || !isTextBox(box)) return;
    if (!this.steps.some((step) => step.type === "prompt"))
      this.steps.push({ type: "prompt", target: locate(box, this.page) });
  };

  private readonly onChange = (event: Event): void => {
    const input = targetOf(event);
    if (input instanceof HTMLInputElement && input.type === "file" && input.files?.length)
      this.addFiles(input, "input");
  };

  private readonly onDrop = (event: Event): void => {
    if ((event as DragEvent).dataTransfer?.files.length) this.addFiles(controlOf(targetOf(event)), "drop");
  };

  private readonly onPaste = (event: Event): void => {
    if ((event as ClipboardEvent).clipboardData?.files.length) this.addFiles(controlOf(targetOf(event)), "paste");
  };

  private addFiles(target: Element | null, how: "input" | "drop" | "paste"): void {
    if (target && !this.steps.some((step) => step.type === "files"))
      this.steps.push({ type: "files", target: locate(target, this.page), how });
  }
}
