import { execFileSync } from "node:child_process";
import postgres from "postgres";

const docker = (...a: string[]) => execFileSync("docker", a, { encoding: "utf8" });

export default async function preparar() {
  try { docker("rm", "-f", "lavafl-e2e"); } catch {}
  const sql = postgres("postgres://lavafl:lavafl@localhost:5433/postgres", { max: 1, onnotice: () => {} });
  await sql.unsafe("drop database if exists lavafl_e2e with (force)");
  await sql.unsafe("create database lavafl_e2e");
  await sql.end();
  const env = {
    DATABASE_URL: "postgres://lavafl:lavafl@db:5432/lavafl_e2e", APP_URL: "http://localhost:3100",
    SETUP_CODIGO: "codigo-teste", WEBHOOK_TOKEN: "token-teste", META_APP_SECRET: "segredo-teste", WHATSAPP_PROVEDOR: "simulado",
    MP_ACCESS_TOKEN: "tok", MP_WEBHOOK_SEGREDO: "segredo-mp", MP_API_URL: "http://host.docker.internal:3199",
  };
  docker("run", "-d", "--name", "lavafl-e2e", "--network", "lavafl-dev_default", "-p", "127.0.0.1:3100:3000", "--add-host", "host.docker.internal:host-gateway",
    ...Object.entries(env).flatMap(([k, v]) => ["-e", `${k}=${v}`]), "lavafl");
  for (let i = 0; i < 60; i++) {
    if (await fetch("http://localhost:3100/api/saude").then((r) => r.ok, () => false)) return () => { docker("rm", "-f", "-v", "lavafl-e2e"); };
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(docker("logs", "lavafl-e2e"));
}
