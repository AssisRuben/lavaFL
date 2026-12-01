import type { NextRequest } from "next/server";
import { confere } from "@/lib/segredo";
import { lerEvolution, receber } from "@/lib/whatsapp/entrada";

export async function POST(req: NextRequest) {
  if (!confere(req.nextUrl.searchParams.get("token"), process.env.WEBHOOK_TOKEN)) return new Response("Não autorizado", { status: 401 });
  const corpo = await req.json().catch(() => null);
  const m = lerEvolution(corpo);
  if (m) await receber(m);
  return Response.json({ ok: true });
}
