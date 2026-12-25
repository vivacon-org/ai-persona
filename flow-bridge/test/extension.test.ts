// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import { NeedsPerson } from "../src/extension/flow-problem.ts";
import { Player } from "../src/extension/player.ts";
import { findControl, locate } from "../src/extension/locator.ts";
import { recipeProblem, shapeProblem, slotFor, type Step } from "../src/extension/recipe.ts";
import { Recorder } from "../src/extension/recorder.ts";

/** A page that behaves like a prompt tool: React-like class names, a button that is disabled without a prompt. */
function openPage(onStart: (prompt: string) => void): void {
  document.body.innerHTML = `
    <img src="https://flow.google.com/old.png">
    <div class="sc-${Math.random()}"><textarea placeholder="What do you want to create?"></textarea></div>
    <button><i>tune</i></button>
    <button id="go" disabled><i>arrow_forward</i><span>Create</span></button>
    <button><span>Create</span></button>`;
  const box = document.querySelector("textarea")!;
  const go = document.querySelector<HTMLButtonElement>("#go")!;
  box.addEventListener("input", () => (go.disabled = !box.value));
  go.addEventListener("click", () => {
    onStart(box.value);
    box.value = "";
  });
}

function addImage(url: string, side: number): void {
  const image = document.createElement("img");
  image.src = url;
  Object.defineProperties(image, { naturalWidth: { value: side }, naturalHeight: { value: side } });
  document.body.append(image);
}

function notice(text: string): void {
  const alert = document.createElement("div");
  alert.setAttribute("role", "alert");
  alert.textContent = text;
  document.body.append(alert);
}

function recordByHand(): Step[] {
  openPage(() => undefined);
  const recorder = new Recorder(document, () => false);
  recorder.start();
  const box = document.querySelector("textarea")!;
  box.click();
  box.value = "my private test prompt";
  box.dispatchEvent(new Event("input", { bubbles: true }));
  document.querySelector<HTMLElement>("#go span")!.click();
  const steps = recorder.stop();
  document.querySelector<HTMLElement>("#go span")!.click();
  return steps;
}

let clock = 0;
const player = new Player({
  page: document,
  now: () => clock,
  wait: async (ms) => void (clock += ms),
});
const job = { id: "j1", kind: "image" as const, prompt: "a cafe\nin the rain", files: [], tall: false };

beforeEach(() => {
  clock = 0;
  // jsdom has none.
  globalThis.PointerEvent ??= MouseEvent as unknown as typeof PointerEvent;
});

describe("recording and repeating", () => {
  it("keeps the controls that were used, not the text that was typed", () => {
    const steps = recordByHand();
    expect(steps).toEqual([
      { type: "prompt", target: { tag: "textarea", role: "", label: "What do you want to create?", nth: 0 } },
      { type: "click", target: { tag: "button", role: "", label: "arrow_forwardCreate", nth: 0 } },
    ]);
    expect(recipeProblem(steps, "image")).toBeNull();
    expect(recipeProblem(steps, "image+files")).toContain("No picture");
    expect(recipeProblem(steps.slice(0, 1), "image")).toContain("last step");
    expect(recipeProblem([], "image")).toContain("No text");
  });

  it("has steps of its own for every kind and shape", () => {
    const files = [{ name: "a", mimeType: "image/png", data: "" }];
    expect(slotFor({ kind: "video", files, tall: false })).toBe("video+files");
    expect(slotFor({ kind: "image", files: [], tall: false })).toBe("image");
    expect(slotFor({ kind: "image", files, tall: true })).toBe("tall+files");
    expect(shapeProblem("image+files", { width: 1080, height: 1350 })).toBeNull();
    expect(shapeProblem("image", { width: 1080, height: 1920 })).toContain("4:5");
    expect(shapeProblem("tall", { width: 1080, height: 1920 })).toBeNull();
    expect(shapeProblem("video", { width: 1280, height: 720 })).toContain("9:16");
  });

  it("finds the format menu again when it shows another format, but no other button by its place", () => {
    document.body.innerHTML = `<button aria-haspopup="menu">Model</button><button aria-haspopup="menu">4:5</button><button>Create</button>`;
    const [, format, create] = document.querySelectorAll("button");
    const [menu, go] = [locate(format!), locate(create!)];
    format!.textContent = "9:16";
    create!.textContent = "Buy credits";
    expect(findControl(menu)).toBe(format);
    expect(findControl(go)).toBeNull();
  });

  it("sees controls and results inside web components", async () => {
    document.body.innerHTML = "<flow-app></flow-app>";
    const root = document.querySelector("flow-app")!.attachShadow({ mode: "open" });
    root.innerHTML = `<textarea placeholder="Prompt"></textarea><button>Create</button>`;
    const [box, go] = [root.querySelector("textarea")!, root.querySelector("button")!];
    const recorder = new Recorder(document, () => false);
    recorder.start();
    box.value = "test";
    box.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
    go.click();
    const steps = recorder.stop();
    expect(steps.map(({ type, target }) => [type, target.label])).toEqual([
      ["prompt", "Prompt"],
      ["click", "Create"],
    ]);
    go.addEventListener("click", () => {
      addImage("https://flow.google.com/deep.png", 1024);
      root.append(document.body.lastElementChild!);
    });
    expect(await player.play({ steps, recordedAt: 0 }, job)).toMatchObject({ url: "https://flow.google.com/deep.png" });
  });

  it("knows what was on the page before the click that starts it", async () => {
    openPage(() => addImage("https://flow.google.com/new.png", 1024));
    const recorder = new Recorder(document, () => false);
    recorder.start();
    document.querySelector<HTMLButtonElement>("#go")!.disabled = false;
    document.querySelector<HTMLElement>("#go")!.click();
    recorder.stop();
    expect([...(await recorder.shownBefore)]).toEqual(["https://flow.google.com/old.png"]);
  });

  it("types the job's prompt, starts it, and takes the new large picture only", async () => {
    const steps = recordByHand();
    let sent = "";
    openPage((prompt) => {
      sent = prompt;
      addImage("https://flow.google.com/avatar.png", 96);
      addImage("https://flow.google.com/new.png", 1024);
    });
    const media = await player.play({ steps, recordedAt: 0 }, job);
    expect(sent).toBe(job.prompt);
    expect(media).toEqual({ url: "https://flow.google.com/new.png", width: 1024, height: 1024 });
  });

  it("does not take an added picture that Flow shows again for the result", async () => {
    const steps = recordByHand();
    openPage(() => {
      addImage("https://flow.google.com/reference-again.png", 1024);
      setTimeout(() => addImage("https://flow.google.com/result.png", 1024));
    });
    const slow = new Player({
      page: document,
      now: () => clock,
      wait: async (ms) => {
        clock += ms;
        if (ms === 1_000) await new Promise((resolve) => setTimeout(resolve));
      },
    });
    const files = [{ name: "a.png", mimeType: "image/png", data: "AQID" }];
    const media = await slow.play({ steps, recordedAt: 0 }, { ...job, files });
    expect(media.url).toBe("https://flow.google.com/result.png");
  });

  it("stops before starting anything when Flow wants a person", async () => {
    const steps = recordByHand();
    let started = false;
    openPage(() => (started = true));
    notice("We noticed unusual activity. Please try again later.");
    await expect(player.play({ steps, recordedAt: 0 }, job)).rejects.toBeInstanceOf(NeedsPerson);
    expect(started).toBe(false);
  });

  it("passes on a refusal, and ignores a notice from before", async () => {
    const steps = recordByHand();
    openPage(() => notice("This prompt might violate our policies."));
    notice("Upload failed");
    const refused = player.play({ steps, recordedAt: 0 }, job);
    await expect(refused).rejects.toThrow("Flow said: This prompt might violate our policies.");
    await expect(refused).rejects.not.toBeInstanceOf(NeedsPerson);
  });

  it("says which control is gone instead of pressing another one", async () => {
    const steps = recordByHand();
    let started = false;
    openPage(() => (started = true));
    document.querySelector("#go")!.remove();
    await expect(player.play({ steps, recordedAt: 0 }, job)).rejects.toThrow('Could not find "arrow_forwardCreate"');
    expect(started).toBe(false);
  });

  it("gives up when nothing comes", async () => {
    const steps = recordByHand();
    openPage(() => undefined);
    await expect(player.play({ steps, recordedAt: 0 }, job)).rejects.toThrow("no result in time");
  });
});
