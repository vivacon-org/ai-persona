import { request } from "./request";

/** Opens another persona and loads the page again, so nothing of the previous one stays on screen or in memory. */
export async function switchPersona(id: string): Promise<void> {
  await request(`/api/personas/${encodeURIComponent(id)}/open`, { method: "POST" });
  reloadAtStart();
}

export async function createPersona(name: string): Promise<void> {
  await request("/api/personas", { json: { name } });
  reloadAtStart();
}

function reloadAtStart(): void {
  history.replaceState(null, "", location.pathname);
  location.reload();
}
