import type { Connection } from "./connection.ts";
import type { Recipe, RecipeSlot } from "./recipe.ts";

export type Recipes = Partial<Record<RecipeSlot, Recipe>>;

/** Where Flow may keep its files, besides the addresses in the manifest. Asked for only when the user allows it. */
export const MORE_ORIGINS: string[] = ["https://*.google.com/*", "https://*.google/*", "https://*.googleapis.com/*"];

export async function loadConnection(): Promise<Connection | null> {
  return (await chrome.storage.local.get<{ connection?: Connection }>("connection")).connection ?? null;
}

export async function saveConnection(connection: Connection): Promise<void> {
  await chrome.storage.local.set({ connection });
}

export async function loadRecipes(): Promise<Recipes> {
  return (await chrome.storage.local.get<{ recipes?: Recipes }>("recipes")).recipes ?? {};
}

export async function saveRecipe(slot: RecipeSlot, recipe: Recipe): Promise<void> {
  await chrome.storage.local.set({ recipes: { ...(await loadRecipes()), [slot]: recipe } });
}
