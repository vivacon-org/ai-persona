/** The message of a caught value: an Error's message, or the value as text (catch variables are `unknown`). */
export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
