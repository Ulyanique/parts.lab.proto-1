import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["src/**/*.test.ts"],
    environment: "node",
    // сборка всех деталей каталога занимает несколько секунд
    testTimeout: 60_000,
  },
});
