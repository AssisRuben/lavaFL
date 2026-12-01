import type { NextRequest } from "next/server";
import { aoNotificar } from "@/lib/cobrancas";
import { assinaturaValida } from "@/lib/mercadopago";

/** O aviso só dispara a consulta; se ela falhar, o 500 faz o Mercado Pago tentar de novo. */
export async function POST(req: NextRequest) {
  const q = req.nextUrl.searchParams;
  const dataId = q.get("data.id");
  const ok = assinaturaValida({ assinatura: req.headers.get("x-signature"), requestId: req.headers.get("x-request-id"), dataId }, process.env.MP_WEBHOOK_SEGREDO);
  if (!ok) return new Response("Não autorizado", { status: 401 });
  if (dataId && (q.get("type") ?? q.get("topic") ?? "order").startsWith("order")) await aoNotificar(dataId);
  return Response.json({ ok: true });
}
