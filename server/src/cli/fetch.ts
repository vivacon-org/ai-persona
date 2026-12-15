import { makeContainer } from "../app/container";
import type { FetchSummary } from "../modules/trends";

// npm run fetch: one trend fetch without the server (for testing).
const container: Awaited<ReturnType<typeof makeContainer>> = await makeContainer();
const summary: FetchSummary = await container.trendFetchService.fetchAll(container.log);
console.log(JSON.stringify(summary, null, 2));
