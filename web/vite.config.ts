import { resolve } from "node:path";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

const watermarkEnabled = process.env.FEATURE_WATERMARK_REMOVAL !== "false";

// The client is built into dist/ and served by the server. In dev, vite proxies API calls to the server.
// When FEATURE_WATERMARK_REMOVAL=false (Cloudflare / CI), @watermark-tab points to an empty stub so src/watermark/ is excluded from dist/.
export default defineConfig({
  root: "src/client",
  plugins: [react()],
  define: {
    __FEATURE_WATERMARK__: JSON.stringify(watermarkEnabled),
  },
  resolve: {
    alias: {
      "@watermark-tab": resolve(
        import.meta.dirname,
        watermarkEnabled ? "src/watermark/client/WatermarkTab.tsx" : "src/client/empty-tab.tsx",
      ),
    },
  },
  build: { outDir: "../../dist", emptyOutDir: true },
  server: { port: 5173, proxy: { "/api": "http://127.0.0.1:8787", "/media": "http://127.0.0.1:8787" } },
});
