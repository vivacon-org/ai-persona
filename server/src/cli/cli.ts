import { makeContainer } from "../app/container";

// npm run fetch: one trend fetch without the server (for testing).
const container = await makeContainer();
const summary = await container.trendFetchService.fetchAll(container.log);
console.log(JSON.stringify(summary, null, 2));
