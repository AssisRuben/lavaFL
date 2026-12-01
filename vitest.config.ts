import os from "node:os";
import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { alias: { "@": path.resolve(import.meta.dirname, "src") } },
  test: {
    include: ["tests/**/*.test.ts"],
    fileParallelism: false,
    globalSetup: "./tests/preparar.ts",
    env: {
      DATABASE_URL: process.env.TEST_DATABASE_URL ?? "postgres://lavafl:lavafl@localhost:5433/lavafl_teste",
      APP_URL: "https://teste.local",
      WHATSAPP_PROVEDOR: "simulado",
      TZ: "UTC",
      ANTHROPIC_API_KEY: "",
      OPENAI_API_KEY: "",
      IA_MODELO: "",
      MP_ACCESS_TOKEN: "",
      MP_TESTE: "",
      UPLOAD_DIR: path.join(os.tmpdir(), "lavafl-teste"),
    },
  },
});
