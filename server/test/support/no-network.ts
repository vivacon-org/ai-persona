// Tests never reach Meta, Gemini or any other server, so they can never use up a real quota.
globalThis.fetch = (async (input: Parameters<typeof fetch>[0]) => {
  throw new Error(`Tests must not use the network (tried ${String(input)})`);
}) as typeof fetch;
