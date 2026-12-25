import { originsFor, parseCode } from "./connection.ts";
import type { BackgroundReply, BackgroundRequest, TabReply, TabRequest } from "./messages.ts";
import { RECIPE_SLOTS, SLOT_NAMES } from "./recipe.ts";
import { loadConnection, loadRecipes, MORE_ORIGINS, saveConnection } from "./settings.ts";

function part<T extends HTMLElement>(id: string, type: new () => T): T {
  const element = document.getElementById(id);
  if (!(element instanceof type)) throw new Error(`popup.html has no ${id}`);
  return element;
}

const status = part("status", HTMLParagraphElement);
const resume = part("resume", HTMLButtonElement);
const workButton = part("work", HTMLButtonElement);
const slots = part("slots", HTMLDivElement);
const allow = part("allow", HTMLButtonElement);
const form = part("connection", HTMLFormElement);
const code = part("code", HTMLInputElement);
const access = part("access", HTMLButtonElement);
const connected = part("connected", HTMLParagraphElement);

const background = (request: BackgroundRequest): Promise<BackgroundReply> => chrome.runtime.sendMessage(request);

/** Null when the open tab is not Flow. */
async function tab(request: TabRequest): Promise<TabReply | null> {
  const [active] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (active?.id === undefined) return null;
  return chrome.tabs.sendMessage<TabRequest, TabReply>(active.id, request).catch(() => null);
}

async function showStatus(): Promise<void> {
  const reply = await background({ type: "status" });
  resume.hidden = !(reply.ok && reply.status?.paused);
  if (!reply.ok) status.textContent = reply.error;
  else if (reply.status?.paused) status.textContent = `Paused: ${reply.status.paused}`;
  else if (reply.status)
    status.textContent = `Connected. Today ${reply.status.usedToday} of ${reply.status.dailyLimit} jobs, ${reply.status.queued} waiting.`;
}

async function showTab(): Promise<void> {
  const state = await tab({ type: "state" });
  const recipes = await loadRecipes();
  workButton.disabled = !state;
  workButton.textContent = !state
    ? "Open a project in Google Flow first"
    : state.working
      ? "Stop using this tab"
      : "Use this Flow tab for jobs";
  workButton.onclick = () => void tab({ type: "work", on: !state?.working }).then(showTab);
  slots.replaceChildren(
    ...RECIPE_SLOTS.map((slot) => {
      const button = document.createElement("button");
      button.textContent = `${recipes[slot] ? "✓" : "○"} ${SLOT_NAMES[slot]}`;
      button.disabled = !state;
      button.onclick = () => void tab({ type: "record", slot }).then(() => window.close());
      return button;
    }),
  );
}

async function showAllow(): Promise<void> {
  allow.hidden = await chrome.permissions.contains({ origins: MORE_ORIGINS });
}

/** The browser asks the user before the extension may reach another address than this computer. */
async function showConnection(): Promise<void> {
  const connection = await loadConnection();
  connected.hidden = !connection;
  access.hidden = true;
  if (!connection) return;
  const { host } = new URL(connection.url);
  const origins = originsFor(connection);
  connected.textContent = `Jobs come from ${host}`;
  access.textContent = `Allow the extension to reach ${host}`;
  access.hidden = !origins.length || (await chrome.permissions.contains({ origins }));
  access.onclick = () => void chrome.permissions.request({ origins }).then(showAll);
}

const showAll = (): Promise<unknown> => Promise.all([showConnection(), showStatus()]);

async function connect(): Promise<void> {
  const connection = parseCode(code.value);
  // Saved first: Chrome may close this window when it asks.
  await saveConnection(connection);
  code.value = "";
  const origins = originsFor(connection);
  if (origins.length) await chrome.permissions.request({ origins });
  await showAll();
}

allow.onclick = () => void chrome.permissions.request({ origins: MORE_ORIGINS }).then(showAllow);
resume.onclick = () => void background({ type: "resume" }).then(showStatus);
form.onsubmit = (event) => {
  event.preventDefault();
  void connect().catch(
    (error: unknown) => (status.textContent = error instanceof Error ? error.message : String(error)),
  );
};

void showAll();
void showTab();
void showAllow();
