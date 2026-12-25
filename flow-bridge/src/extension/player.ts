import type { JobFile, WorkerJob } from "../protocol.ts";
import { FlowNotices } from "./flow-problem.ts";
import { findControl } from "./locator.ts";
import type { Locator, Recipe, Step } from "./recipe.ts";
import { notTheResult, waitForMedia, type FoundMedia } from "./result-watcher.ts";

export type PlayerDeps = { page: Document; wait: (ms: number) => Promise<void>; now: () => number };

const CONTROL_TIMEOUT_MS = 60_000;

function toFile({ name, mimeType, data }: JobFile): File {
  return new File([Uint8Array.from(atob(data), (char) => char.charCodeAt(0))], name, { type: mimeType });
}

/** Menus of Flow open on pointer events, buttons on click. */
function click(element: Element): void {
  const options = { bubbles: true, cancelable: true, composed: true, button: 0 };
  element.dispatchEvent(new PointerEvent("pointerdown", { ...options, isPrimary: true }));
  element.dispatchEvent(new MouseEvent("mousedown", options));
  element.dispatchEvent(new PointerEvent("pointerup", { ...options, isPrimary: true }));
  element.dispatchEvent(new MouseEvent("mouseup", options));
  if (element instanceof HTMLElement) element.click();
}

function typePrompt(box: Element, prompt: string, page: Document): void {
  if (!(box instanceof HTMLElement)) throw new Error("The prompt box is not a text box.");
  box.focus();
  if (box instanceof HTMLTextAreaElement || box instanceof HTMLInputElement) {
    // Through the prototype's setter: React ignores a value that is set on the element itself.
    const prototype = box instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(prototype, "value")?.set?.call(box, prompt);
    box.dispatchEvent(
      new InputEvent("input", { bubbles: true, composed: true, inputType: "insertText", data: prompt }),
    );
  } else {
    page.getSelection()?.selectAllChildren(box);
    // One line: a line break could send the prompt before the pictures are added.
    page.execCommand("insertText", false, prompt.replace(/\s*\n\s*/g, " "));
  }
  const typed = "value" in box ? String(box.value) : (box.textContent ?? "");
  const start = (text: string): string => text.replace(/\s+/g, "").slice(0, 40);
  if (start(typed) !== start(prompt))
    throw new Error("The prompt could not be typed into Flow. Record the steps again.");
}

function addFiles(target: Element, how: "input" | "drop" | "paste", files: readonly JobFile[]): void {
  const transfer = new DataTransfer();
  const single = target instanceof HTMLInputElement && !target.multiple;
  for (const file of single ? files.slice(0, 1) : files) transfer.items.add(toFile(file));
  if (how === "input" && target instanceof HTMLInputElement) {
    target.files = transfer.files;
    target.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
    target.dispatchEvent(new Event("change", { bubbles: true }));
  } else if (how === "paste") {
    target.dispatchEvent(
      new ClipboardEvent("paste", { bubbles: true, cancelable: true, composed: true, clipboardData: transfer }),
    );
  } else {
    for (const type of ["dragenter", "dragover", "drop"])
      target.dispatchEvent(
        new DragEvent(type, { bubbles: true, cancelable: true, composed: true, dataTransfer: transfer }),
      );
  }
}

const nameOf = ({ label, tag }: Locator): string => (label ? `"${label}"` : `the ${tag}`);

/** Repeats a recording with the job's own prompt and pictures, then waits for what Flow makes. */
export class Player {
  private readonly deps: PlayerDeps;

  constructor(deps: PlayerDeps) {
    this.deps = deps;
  }

  async play(recipe: Recipe, job: WorkerJob): Promise<FoundMedia> {
    const { page, wait, now } = this.deps;
    FlowNotices.requireNoCheck(page);
    const notices = new FlowNotices(page);
    for (const step of recipe.steps.slice(0, -1)) {
      await this.run(step, job);
      await wait(400);
      notices.check();
    }
    const start = recipe.steps.at(-1);
    if (start?.type !== "click") throw new Error("The recording has no last click. Record the steps again.");
    // Enabled only once the pictures are uploaded.
    const button = await this.control(start.target);
    const before = notTheResult(page, job.files.length > 0, wait);
    click(button);
    return waitForMedia({ page, kind: job.kind, before: await before, notices, wait, now });
  }

  private async run(step: Step, job: WorkerJob): Promise<void> {
    const target = await this.control(step.target);
    if (step.type === "click") click(target);
    else if (step.type === "prompt") typePrompt(target, job.prompt, this.deps.page);
    else addFiles(target, step.how, job.files);
  }

  private async control(locator: Locator): Promise<Element> {
    const { page, wait, now } = this.deps;
    const end = now() + CONTROL_TIMEOUT_MS;
    for (;;) {
      const element = findControl(locator, page);
      if (element) return element;
      if (now() >= end)
        throw new Error(`Could not find ${nameOf(locator)} in Flow. Open a project, or record the steps again.`);
      await wait(250);
    }
  }
}
