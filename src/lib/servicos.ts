import { and, eq, inArray } from "drizzle-orm";
import type { ServicoOpcao } from "@/componentes/Servicos";
import { db, servicoPrecos, servicos } from "@/db";

export async function servicosOpcoes(online = false): Promise<ServicoOpcao[]> {
  const lista = await db.select().from(servicos)
    .where(and(eq(servicos.ativo, true), online ? eq(servicos.online, true) : undefined)).orderBy(servicos.adicional, servicos.ordem, servicos.id);
  if (!lista.length) return [];
  const ps = await db.select().from(servicoPrecos).where(inArray(servicoPrecos.servicoId, lista.map((s) => s.id)));
  return lista.map(({ id, nome, descricao, adicional }) => ({
    id, nome, descricao, adicional,
    precos: Object.fromEntries(ps.filter((p) => p.servicoId === id).map((p) => [p.porte, { precoCents: p.precoCents, duracaoMin: p.duracaoMin }])),
  }));
}
