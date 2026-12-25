import type { WorkerJob } from "../protocol.ts";
import { FlowNotices, NeedsPerson } from "./flow-problem.ts";
import type { BackgroundReply, BackgroundRequest, TabReply, TabRequest } from "./messages.ts";
import { Player } from "./player.ts";
import { kindOfSlot, recipeProblem, shapeProblem, SLOT_NAMES, slotFor, type RecipeSlot } from "./recipe.ts";
import { Recorder } from "./recorder.ts";
import { waitForMedia, type FoundMedia } from "./result-watcher.ts";
import { loadRecipes, saveRecipe } from "./settings.ts";
import { StatusBar } from "./status-bar.ts";

/** Kept per tab, so a reload of Flow goes on working and a second Flow tab stays the user's own. */
const WORKING = "flow-bridge-working";
const WORKER = "flow-bridge-worker";

const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

const bar = new StatusBar(document);
const player = new Player({ page: document, wait, now: Date.now });
let recorder: Recorder | null = null;
let looping = false;

/** The same after a reload, so the bridge knows that the job this tab had is lost. */
function workerId(): string {
  const saved = sessionStorage.getItem(WORKER) ?? crypto.randomUUID();
  sessionStorage.setItem(WORKER, saved);
  return saved;
}

const isWorking = (): boolean => sessionStorage.getItem(WORKING) === "1";

async function ask(request: BackgroundRequest): Promise<Extract<BackgroundReply, { ok: true }>> {
  const reply: BackgroundReply = await chrome.runtime.sendMessage(request);
  if (!reply.ok) throw new Error(reply.error);
  return reply;
}

/** Only this page can read its own blob addresses. */
const isLocal = (url: string): boolean => url.startsWith("blob:") || url.startsWith("data:");
const readLocal = async (url: string): Promise<Blob> => (await fetch(url)).blob();

async function deliver(jobId: string, { url, width, height }: FoundMedia): Promise<void> {
  if (!isLocal(url)) {
    await ask({ type: "output-url", jobId, url, width, height });
    return;
  }
  const file = await readLocal(url);
  const bytes = new Uint8Array(await file.arrayBuffer());
  let binary = "";
  for (let at = 0; at < bytes.length; at += 0x8000) binary += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
  await ask({ type: "output-data", jobId, data: btoa(binary), mimeType: file.type, width, height });
}

async function work(job: WorkerJob): Promise<void> {
  const slot = slotFor(job);
  bar.show(`Working: ${SLOT_NAMES[slot]}`);
  try {
    const recipe = (await loadRecipes())[slot];
    if (!recipe) throw new Error(`Record the steps for "${SLOT_NAMES[slot]}" in the extension first.`);
    await deliver(job.id, await player.play(recipe, job));
  } catch (error) {
    // Paused first: nothing may be ordered between the two.
    if (error instanceof NeedsPerson) {
      setWorking(false);
      await ask({ type: "pause", reason: error.message });
    }
    await ask({ type: "fail", jobId: job.id, message: messageOf(error) });
    if (error instanceof NeedsPerson)
      bar.show("Paused. Look at Flow's message, then press Resume and use this tab again.");
  }
}

async function loop(): Promise<void> {
  if (looping) return;
  looping = true;
  while (isWorking() && !recorder) {
    try {
      bar.show("Ready for jobs");
      const { job } = await ask({ type: "claim", worker: workerId() });
      if (job && (recorder || !isWorking()))
        await ask({ type: "fail", jobId: job.id, message: "The Flow tab was just taken off work." });
      else if (job) await work(job);
      else await wait(500);
    } catch (error) {
      bar.show(messageOf(error));
      await wait(10_000);
    }
  }
  looping = false;
}

function setWorking(on: boolean): void {
  sessionStorage.setItem(WORKING, on ? "1" : "0");
  if (on) void loop();
  else bar.hide();
}

/** The one made by hand is also the test: can it be found on the page, and read? */
async function prove(slot: RecipeSlot, before: ReadonlySet<string>): Promise<string> {
  const notices = new FlowNotices(document);
  const media = await waitForMedia({ page: document, kind: kindOfSlot(slot), before, notices, wait, now: Date.now });
  const { url, width, height } = media;
  const bytes = isLocal(url) ? (await readLocal(url)).size : ((await ask({ type: "probe", url })).bytes ?? 0);
  const problem = shapeProblem(slot, media);
  const found = `${width}×${height}, ${(bytes / 1_048_576).toFixed(1)} MB`;
  return problem
    ? `The result can be read (${found}). ${problem} Choose another format in Flow while you record again.`
    : `It works: the result was found and read (${found}).`;
}

function record(slot: RecipeSlot): void {
  recorder?.stop();
  const current = new Recorder(document, (target) => bar.contains(target));
  recorder = current;
  current.start();
  // Also while the result is awaited: a job would click around in the same tab.
  const end = (): void => {
    if (recorder !== current) return;
    recorder = null;
    if (isWorking()) void loop();
  };
  bar.show(`Recording "${SLOT_NAMES[slot]}": make one by hand. Press Save right after the click that starts it.`, [
    {
      label: "Save",
      run: () => {
        const steps = current.stop();
        const problem = recipeProblem(steps, slot);
        if (problem) {
          end();
          return bar.show(`Not saved. ${problem}`);
        }
        bar.show(`Saved: ${steps.length} steps. Now waiting for the result, to test that it can be read…`);
        void saveRecipe(slot, { steps, recordedAt: Date.now() })
          .then(async () => prove(slot, await current.shownBefore))
          .catch((error: unknown) => `The steps are saved, but the test failed. ${messageOf(error)}`)
          .then((message) => {
            if (recorder !== current) return;
            bar.show(message, [{ label: "OK", run: () => (end(), isWorking() || bar.hide()) }]);
          });
      },
    },
    {
      label: "Cancel",
      run: () => {
        current.stop();
        end();
        bar.hide();
      },
    },
  ]);
}

chrome.runtime.onMessage.addListener((request: TabRequest, _sender, reply: (value: TabReply) => void) => {
  if (request.type === "work") setWorking(request.on);
  if (request.type === "record") record(request.slot);
  reply({ working: isWorking(), recording: recorder !== null });
});

if (isWorking()) void loop();
