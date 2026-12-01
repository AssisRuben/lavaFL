import { defineConfig } from "@playwright/test";

// Testa a imagem de produção (docker build -t lavafl .) com banco descartável.
export default defineConfig({
  testDir: "./e2e",
  workers: 1,
  timeout: 90_000,
  globalSetup: "./e2e/preparar.ts",
  use: { baseURL: "http://localhost:3100", locale: "pt-BR", timezoneId: "America/Sao_Paulo", trace: "retain-on-failure" },
});
