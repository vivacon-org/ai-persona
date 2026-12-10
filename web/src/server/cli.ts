import { makeContainer } from "./container";

// npm run fetch: one trend fetch without the server (for testing).
const c = await makeContainer();
const s = await c.trendFetch.fetchAll(c.log);
console.log(JSON.stringify(s, null, 2));
