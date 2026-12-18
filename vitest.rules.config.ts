import { defineConfig } from "vitest/config";

// Testes das regras do Firestore/Storage. Exigem o emulador: use `npm run test:rules`.
export default defineConfig({
  test: { environment: "node", include: ["tests-rules/**/*.test.ts"], testTimeout: 20000, fileParallelism: false },
});
