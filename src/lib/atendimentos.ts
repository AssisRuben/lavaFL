import { and, asc, desc, eq, inArray, or, sql } from "drizzle-orm";
import { clientes, db, ordens, veiculos, type Status, type Tx } from "@/db";

// Consultas do ponto de vista do cliente: usadas pelo site e pelo agente. Sempre filtram pelo cliente.

export const resumoItens = sql<string>`(select coalesce(string_agg(i.descricao, ' + ' order by i.id), '') from ordem_itens i where i.ordem_id = "ordens"."id")`;
export const somaPaga = sql<number>`(select coalesce(sum(l.valor_cents), 0)::int from lancamentos l where l.ordem_id = "ordens"."id" and l.tipo = 'receita' and l.estornado_em is null)`;

const EM_ABERTO: Status[] = ["agendado", "aguardando", "lavando", "acabamento", "pronto"];

export async function atendimentosDo(tx: Tx, clienteId: number, quais: "abertos" | "historico", limite = 10) {
  const base = tx.select({ o: ordens, placa: veiculos.placa, modelo: veiculos.modelo, itens: resumoItens, pago: somaPaga })
    .from(ordens).innerJoin(veiculos, eq(veiculos.id, ordens.veiculoId));
  return quais === "abertos"
    ? base.where(and(eq(ordens.clienteId, clienteId), inArray(ordens.status, EM_ABERTO))).orderBy(asc(ordens.inicioPrevisto)).limit(limite)
    : base.where(and(eq(ordens.clienteId, clienteId), inArray(ordens.status, ["entregue", "cancelado", "faltou"]))).orderBy(desc(ordens.inicioPrevisto)).limit(limite);
}

/** A ordem só se for deste cliente. */
export async function ordemDoCliente(tx: Tx, clienteId: number, ordemId: number) {
  const [o] = await tx.select().from(ordens).where(and(eq(ordens.id, ordemId), eq(ordens.clienteId, clienteId)));
  return o ?? null;
}

/** Veículos no nome do cliente ou que ele já trouxe. */
export async function veiculosDo(tx: Tx, clienteId: number) {
  return tx.select({ id: veiculos.id, placa: veiculos.placa, porte: veiculos.porte, modelo: veiculos.modelo, cor: veiculos.cor }).from(veiculos)
    .where(or(
      eq(veiculos.clienteId, clienteId),
      sql`exists (select 1 from ordens o where o.veiculo_id = "veiculos"."id" and o.cliente_id = ${clienteId} and o.status not in ('cancelado', 'faltou'))`,
    )).orderBy(asc(veiculos.id)).limit(20);
}

export async function ultimaLavagem(tx: Tx, clienteId: number) {
  const [o] = await tx.select({ id: ordens.id, placa: veiculos.placa, porte: ordens.porte, itens: resumoItens,
    servicoIds: sql<number[]>`(select coalesce(json_agg(i.servico_id order by i.id), '[]') from ordem_itens i where i.ordem_id = "ordens"."id")` })
    .from(ordens).innerJoin(veiculos, eq(veiculos.id, ordens.veiculoId))
    .where(and(eq(ordens.clienteId, clienteId), eq(ordens.status, "entregue"))).orderBy(desc(ordens.entregueEm)).limit(1);
  return o ?? null;
}

/** Cadastro feito pelo link do WhatsApp. Com telefone confirmado, ele vira a identificação. */
export async function cadastrarPeloWhatsapp(
  contato: string, telefoneConfirmado: string | null,
  d: { nome: string; telefoneInformado: string; aceitaPromo: boolean; placa: string; porte: "moto" | "hatch" | "seda" | "suv" | "picape"; modelo: string; cor: string },
) {
  return db.transaction(async (tx) => {
    const valores = {
      nome: d.nome, telefone: telefoneConfirmado, telefoneInformado: telefoneConfirmado ? "" : d.telefoneInformado,
      aceitaPromo: d.aceitaPromo, aceitaPromoEm: d.aceitaPromo ? new Date() : null,
    };
    let [c] = await tx.insert(clientes).values(valores).onConflictDoNothing({ target: clientes.telefone }).returning();
    if (!c) [c] = await tx.select().from(clientes).where(eq(clientes.telefone, telefoneConfirmado!)); // dois envios ao mesmo tempo
    if (!telefoneConfirmado) await tx.execute(sql`update conversas set cliente_id = ${c.id} where telefone = ${contato} and cliente_id is null`);
    await adicionarVeiculo(tx, c.id, d);
    return c;
  });
}

/** Placa nova entra no nome do cliente; placa já conhecida não muda de dono por conta própria. */
export async function adicionarVeiculo(tx: Tx, clienteId: number, v: { placa: string; porte: "moto" | "hatch" | "seda" | "suv" | "picape"; modelo: string; cor: string }) {
  const r = await tx.insert(veiculos).values({ placa: v.placa, porte: v.porte, modelo: v.modelo, cor: v.cor, clienteId })
    .onConflictDoNothing({ target: veiculos.placa }).returning({ id: veiculos.id });
  if (r.length) return true;
  const [meu] = await tx.select({ id: veiculos.id }).from(veiculos).where(and(eq(veiculos.placa, v.placa), eq(veiculos.clienteId, clienteId)));
  return !!meu;
}
