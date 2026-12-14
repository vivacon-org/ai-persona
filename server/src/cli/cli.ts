import { makeContainer } from "../app/container";

// npm run fetch: one trend fetch without the server (for testing).
const container: Awaited<ReturnType<typeof makeContainer>> = await makeContainer();
const summary: import("../modules/trends/index").FetchSummary = await container.trendFetchService.fetchAll(
  container.log,
);
console.log(JSON.stringify(summary, null, 2));
