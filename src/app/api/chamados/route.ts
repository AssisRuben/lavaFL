import { desc, eq, sql } from "drizzle-orm";
import { clientes, conversas, db } from "@/db";
import { usuarioAtual } from "@/lib/auth";
import { nomeDoContato } from "@/lib/contatos";

/** Conversas que o agente passou para a equipe: o painel consulta para tocar o alerta. */
export async function GET() {
  const u = await usuarioAtual();
  if (!u || u.papel === "lavador") return Response.json({ erro: "Não autorizado" }, { status: 401 });
  const linhas = await db.select({ contato: conversas.contato, nome: conversas.nome, cliente: clientes.nome, motivo: conversas.motivoHumano }).from(conversas)
    .leftJoin(clientes, sql`${clientes.telefone} = ${conversas.contato} or ${clientes.id} = ${conversas.clienteId}`)
    .where(eq(conversas.aguardandoHumano, true)).orderBy(desc(conversas.ultimaEm)).limit(20);
  const porContato = new Map(linhas.map((l) => [l.contato, { contato: l.contato, nome: l.cliente ?? (l.nome || nomeDoContato(l.contato)), motivo: l.motivo }]));
  const chamados = [...porContato.values()];
  return Response.json({ chamados }, { headers: { "Cache-Control": "no-store" } });
}
