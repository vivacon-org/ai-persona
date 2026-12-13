import { resolve } from "node:path";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

const cfBuild = process.env.CF_BUILD === "1";

// The client is built into dist/ and served by the server. In dev, vite proxies API calls to the server.
export default defineConfig({
  root: "src/client",
  plugins: [react()],
  resolve: {
    alias: {
      "@watermark-tab": resolve(
        import.meta.dirname,
        cfBuild ? "src/client/watermark-stub.tsx" : "watermark/client/WatermarkTab.tsx",
      ),
    },
  },
  build: { outDir: "../../dist", emptyOutDir: true },
  server: { port: 5173, proxy: { "/api": "http://127.0.0.1:8787", "/media": "http://127.0.0.1:8787" } },
});
