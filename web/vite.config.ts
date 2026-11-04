import path from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// SharedArrayBuffer (threaded WASM) needs cross-origin isolation.
const isolation = {
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Embedder-Policy": "require-corp",
};

export default defineConfig({
  plugins: [react()],
  resolve: { alias: { "@": path.resolve(__dirname, "src") } },
  server: { headers: isolation },
  preview: { headers: isolation },
  worker: { format: "es" },
  build: { target: "esnext" },
});
