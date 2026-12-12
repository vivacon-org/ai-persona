import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// The client is built into dist/ and served by the server. In dev, vite proxies API calls to the server.
export default defineConfig({
  root: "src/client",
  plugins: [react()],
  build: { outDir: "../../dist", emptyOutDir: true },
  server: { port: 5173, proxy: { "/api": "http://127.0.0.1:8787", "/media": "http://127.0.0.1:8787" } },
});
