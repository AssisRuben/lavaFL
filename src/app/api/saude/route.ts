import { sql } from "drizzle-orm";
import { connection } from "next/server";
import { db } from "@/db";

export async function GET() {
  await connection();
  try {
    await db.execute(sql`select 1`);
    // A versão (commit) deixa a publicação automática confirmar que a imagem nova entrou no ar.
    return Response.json({ ok: true, versao: process.env.VERSAO || "dev" });
  } catch {
    return Response.json({ ok: false }, { status: 503 });
  }
}
