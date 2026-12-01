import postgres from "postgres";

export default async function preparar() {
  const url = new URL(process.env.TEST_DATABASE_URL ?? "postgres://lavafl:lavafl@localhost:5433/lavafl_teste");
  const nome = url.pathname.slice(1);
  if (!nome.endsWith("_teste")) throw new Error("O banco de teste precisa terminar em _teste");
  url.pathname = "/postgres";
  const sql = postgres(url.toString(), { max: 1, onnotice: () => {} });
  await sql.unsafe(`drop database if exists ${nome} with (force)`);
  await sql.unsafe(`create database ${nome}`);
  await sql.end();
}
