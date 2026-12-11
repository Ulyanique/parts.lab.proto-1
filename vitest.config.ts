import { defineConfig } from "vitest/config";
import path from "node:path";
import { fileURLToPath } from "node:url";

export default defineConfig({
  resolve: { alias: { "@": path.resolve(path.dirname(fileURLToPath(import.meta.url)), "src") } },
  test: {
    include: ["src/**/*.test.ts"],
    environment: "node",
    // сборка всех деталей каталога занимает несколько секунд
    testTimeout: 60_000,
  },
});
