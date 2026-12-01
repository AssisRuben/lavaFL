import { createHmac } from "node:crypto";
import { confere } from "./segredo";

// API de Orders do Mercado Pago (Pix com confirmação automática).
// https://www.mercadopago.com.br/developers/pt/docs/checkout-api-orders/payment-integration/websites/pix

export const mpConfigurado = () => !!process.env.MP_ACCESS_TOKEN;
export const VALIDADE_HORAS = 24; // prazo padrão do Pix no Mercado Pago

/** `status` 0 = sem resposta (rede ou tempo esgotado): o resultado é desconhecido. */
export class ErroMP extends Error {
  constructor(readonly status: number, readonly codigo: string, detalhe: string) {
    super(`Mercado Pago ${status || "sem resposta"}${codigo ? ` (${codigo})` : ""}: ${detalhe}`);
  }
}

export type OrderMP = {
  id: string; status: string; status_detail?: string; external_reference?: string; total_amount?: string; total_paid_amount?: string;
  transactions?: {
    payments?: {
      id: string; status?: string; status_detail?: string; amount?: string; paid_amount?: string;
      payment_method?: { qr_code?: string; ticket_url?: string };
    }[];
  };
};

async function chamar<T = OrderMP>(metodo: "GET" | "POST", caminho: string, idempotencia?: string, corpo?: unknown): Promise<T> {
  let r: Response;
  try {
    r = await fetch(`${(process.env.MP_API_URL || "https://api.mercadopago.com").replace(/\/$/, "")}${caminho}`, {
      method: metodo, signal: AbortSignal.timeout(15_000),
      headers: {
        Authorization: `Bearer ${process.env.MP_ACCESS_TOKEN}`, Accept: "application/json",
        ...(corpo ? { "Content-Type": "application/json" } : {}), ...(idempotencia ? { "X-Idempotency-Key": idempotencia } : {}),
      },
      body: corpo ? JSON.stringify(corpo) : undefined,
    });
  } catch (e) {
    throw new ErroMP(0, "", e instanceof Error ? e.message : String(e));
  }
  const texto = await r.text();
  let j: any = null;
  try { j = JSON.parse(texto); } catch {}
  if (!r.ok || !j?.id) {
    const erro = j?.errors?.[0];
    throw new ErroMP(r.status, erro?.code ?? "", [erro?.message, ...(erro?.details ?? [])].filter(Boolean).join("; ").slice(0, 300) || texto.slice(0, 200));
  }
  return j;
}

const id = (s: string) => encodeURIComponent(s);

let contaConferida = "";

/** Trava: com MP_TESTE=true só cria cobrança se o token for de um usuário de teste. Evita cobrar de verdade por engano. */
async function exigirContaDeTeste() {
  const token = process.env.MP_ACCESS_TOKEN!;
  if (contaConferida === token) return;
  const c = await chamar<{ tags?: string[]; nickname?: string; email?: string }>("GET", "/users/me");
  if (!c.tags?.includes("test_user") && !/^TEST/i.test(c.nickname ?? "") && !/@testuser\.com$/i.test(c.email ?? ""))
    throw new ErroMP(403, "conta_real", "MP_TESTE=true, mas o token é de uma conta real");
  contaConferida = token;
}

export async function criarPix(p: { cents: number; txid: string }) {
  if (process.env.MP_TESTE === "true") await exigirContaDeTeste();
  const valor = (p.cents / 100).toFixed(2);
  return chamar("POST", "/v1/orders", p.txid, {
    type: "online", processing_mode: "automatic", external_reference: p.txid, total_amount: valor,
    transactions: { payments: [{ amount: valor, payment_method: { id: "pix", type: "bank_transfer" }, expiration_time: `PT${VALIDADE_HORAS}H` }] },
    payer: {
      email: process.env.MP_EMAIL_PAGADOR || "comprador@testuser.com",
      ...(process.env.MP_TESTE === "true" ? { first_name: "APRO" } : {}), // no ambiente de teste, aprova sozinho
    },
  });
}

export const buscarOrder = (orderId: string) => chamar("GET", `/v1/orders/${id(orderId)}`);
export const cancelarOrder = (orderId: string, txid: string) => chamar("POST", `/v1/orders/${id(orderId)}/cancel`, `cancela-${txid}`);
/** Devolução total (sem corpo). */
export const devolverOrder = (orderId: string, txid: string) => chamar("POST", `/v1/orders/${id(orderId)}/refund`, `devolve-${txid}`);

/** Código Pix do pedido; null enquanto o Mercado Pago ainda processa. */
export const codigoDe = (o: OrderMP) => o.transactions?.payments?.[0]?.payment_method?.qr_code || null;
export const ticketDe = (o: OrderMP) => o.transactions?.payments?.[0]?.payment_method?.ticket_url ?? "";

export type Situacao = "aguardando" | "paga" | "devolvida" | "contestada" | "encerrada";

export function situacao(o: OrderMP): Situacao {
  if (o.status === "refunded" || o.status_detail === "refunded") return "devolvida";
  if (o.status === "charged_back") return o.status_detail === "reimbursed" ? "paga" : o.status_detail === "settled" ? "devolvida" : "contestada";
  if (o.status === "processed") return "paga"; // inclui partially_refunded
  if (["canceled", "cancelled", "failed", "expired"].includes(o.status)) return "encerrada";
  return "aguardando";
}

const centavos = (v?: string) => {
  const n = Math.round(Number(v) * 100);
  return Number.isFinite(n) && n > 0 ? n : null;
};

/** Quanto de fato entrou. */
export function valorPago(o: OrderMP) {
  const soma = (o.transactions?.payments ?? []).filter((p) => p.status === "processed").reduce((t, p) => t + (centavos(p.paid_amount) ?? centavos(p.amount) ?? 0), 0);
  return centavos(o.total_paid_amount) ?? (soma || null) ?? centavos(o.total_amount);
}

/** Assinatura do aviso: HMAC-SHA256 de "id:...;request-id:...;ts:...;" com o segredo do painel do Mercado Pago. */
export function assinaturaValida(h: { assinatura: string | null; requestId: string | null; dataId: string | null }, segredo: string | undefined) {
  if (!segredo || !h.assinatura) return false;
  const partes = Object.fromEntries(h.assinatura.split(",").map((p) => p.trim().split("=", 2)));
  if (!/^\d+$/.test(partes.ts ?? "") || !partes.v1) return false;
  const manifesto = (dataId: string | null) =>
    `${dataId ? `id:${dataId};` : ""}${h.requestId ? `request-id:${h.requestId};` : ""}ts:${partes.ts};`;
  // A documentação e o SDK divergem sobre pôr o id em minúsculas; as duas formas exigem o segredo.
  return [h.dataId, h.dataId?.toLowerCase() ?? null].some((x) => confere(partes.v1, createHmac("sha256", segredo).update(manifesto(x)).digest("hex")));
}
