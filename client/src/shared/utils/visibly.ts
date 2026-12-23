/** Long enough to see that something happened. */
const VISIBLE_MS: number = 500;

/** Runs a refresh that is often done at once, but lets its loading bar show long enough to be seen. */
export async function visibly(action: () => Promise<unknown>): Promise<void> {
  await Promise.all([action(), new Promise((resolve) => setTimeout(resolve, VISIBLE_MS))]);
}
