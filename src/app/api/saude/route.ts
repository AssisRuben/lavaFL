import { sql } from "drizzle-orm";
import { connection } from "next/server";
import { db } from "@/db";
import { modoTeste } from "@/lib/whatsapp/provedores";

export async function GET() {
  await connection();
  try {
    await db.execute(sql`select 1`);
    // A versão (commit) deixa a publicação automática confirmar que a imagem nova entrou no ar.
    // WhatsApp: só o modo, nunca chave ou endereço. Serve para conferir se o Ambiente do servidor valeu.
    return Response.json({ ok: true, versao: process.env.VERSAO || "dev", whatsapp: process.env.WHATSAPP_PROVEDOR || "simulado", teste: modoTeste() });
  } catch {
    return Response.json({ ok: false }, { status: 503 });
  }
}
