import type { NextRequest } from "next/server";
import { assinaturaMeta, confere } from "@/lib/segredo";
import { lerOficial, receber } from "@/lib/whatsapp/entrada";

/** Verificação feita pela Meta ao cadastrar o webhook. */
export async function GET(req: NextRequest) {
  const p = req.nextUrl.searchParams;
  if (p.get("hub.mode") === "subscribe" && confere(p.get("hub.verify_token"), process.env.WEBHOOK_TOKEN)) return new Response(p.get("hub.challenge") ?? "");
  return new Response("Não autorizado", { status: 403 });
}

export async function POST(req: NextRequest) {
  const bruto = await req.text();
  if (!confere(req.headers.get("x-hub-signature-256"), assinaturaMeta(bruto, process.env.META_APP_SECRET))) return new Response("Não autorizado", { status: 401 });
  let corpo: unknown;
  try { corpo = JSON.parse(bruto); } catch { return new Response("JSON inválido", { status: 400 }); }
  for (const m of lerOficial(corpo)) await receber(m);
  return Response.json({ ok: true });
}
