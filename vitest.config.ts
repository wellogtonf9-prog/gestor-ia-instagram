import { defineConfig } from "vitest/config";

// Testes do frontend (rápidos, sem emulador). Os testes de regras têm config própria: vitest.rules.config.ts
export default defineConfig({
  test: {
    environment: "node",
    include: ["src/**/*.test.{ts,tsx}"],
    exclude: ["functions/**", "tests-rules/**", "node_modules/**"],
  },
});
