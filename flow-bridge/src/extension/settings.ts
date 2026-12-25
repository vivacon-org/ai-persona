import type { Recipe, RecipeSlot } from "./recipe.ts";

export type Connection = { bridgeUrl: string; key: string };
export type Recipes = Partial<Record<RecipeSlot, Recipe>>;

/** Where Flow may keep its files, besides the addresses in the manifest. Asked for only when the user allows it. */
export const MORE_ORIGINS: string[] = ["https://*.google.com/*", "https://*.google/*", "https://*.googleapis.com/*"];

const DEFAULT_URL = "http://127.0.0.1:8790";

export async function loadConnection(): Promise<Connection> {
  const saved = await chrome.storage.local.get<Partial<Connection>>(["bridgeUrl", "key"]);
  return { bridgeUrl: saved.bridgeUrl || DEFAULT_URL, key: saved.key ?? "" };
}

export async function saveConnection({ bridgeUrl, key }: Connection): Promise<void> {
  const { protocol, hostname, origin } = new URL(bridgeUrl);
  // The key and the results go there: only this computer.
  if (protocol !== "http:" || !["127.0.0.1", "localhost"].includes(hostname))
    throw new Error("The bridge must run on this computer (http://127.0.0.1:8790).");
  await chrome.storage.local.set({ bridgeUrl: origin, key });
}

export async function loadRecipes(): Promise<Recipes> {
  return (await chrome.storage.local.get<{ recipes?: Recipes }>("recipes")).recipes ?? {};
}

export async function saveRecipe(slot: RecipeSlot, recipe: Recipe): Promise<void> {
  await chrome.storage.local.set({ recipes: { ...(await loadRecipes()), [slot]: recipe } });
}
