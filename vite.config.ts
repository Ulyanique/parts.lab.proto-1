import path from "path";
import { fileURLToPath } from "url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { viteSingleFile } from "vite-plugin-singlefile";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// https://vite.dev/config/
export default defineConfig(({ mode }) => ({
  plugins: [react(), tailwindcss(), viteSingleFile()],
  server: {
    allowedHosts: [".e2b.app"],
  },
  resolve: {
    alias: [
      // Explicit test build only; ordinary builds resolve the disabled production stub.
      { find: "@/engine/cageFeature", replacement: path.resolve(__dirname, mode === "cage-guard-study" ? "scripts/cage-guard-feature.ts" : mode === "cage-source-study" ? "scripts/cage-source-feature.ts" : mode === "cage-experiment" ? "src/engine/experimental/cageFeature.ts" : "src/engine/cageFeature.ts") },
      { find: "@", replacement: path.resolve(__dirname, "src") },
    ],
  },
  build: mode === "cage-experiment" ? { outDir: "dist/cage-integration", emptyOutDir: true } : mode === "cage-source-study" ? { outDir: "dist/cage-source-study", emptyOutDir: true } : mode === "cage-guard-study" ? { outDir: "dist/cage-guard-study", emptyOutDir: true } : {},
}));
