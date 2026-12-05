import { and, desc, eq, gt, lt, sql } from "drizzle-orm";
import { conversas, db, mensagens, type Tx } from "@/db";
import { lerArquivo } from "../arquivos";
import { mascararLink } from "../contatos";
import type { Aviso } from "./modelos";
import { ErroDefinitivo, liberado, provedor } from "./provedores";

const VALIDADE_MS = 6 * 3_600_000; // aviso atrasado demais atrapalha mais do que ajuda
const MAX_TENTATIVAS = 5;

type Nova = {
  contato: string | null; ordemId?: number; chave?: string; midia?: string; autor?: "sistema" | "agente" | "equipe";
} & (Aviso | { texto: string });

/** Grava na fila. Dentro de uma transação, o aviso só existe se a operação for confirmada. Retorna se era novo. */
export async function enfileirar(tx: Tx, m: Nova) {
  if (!m.contato) return false;
  const r = await tx.insert(mensagens).values({
    contato: m.contato, ordemId: m.ordemId, chave: m.chave, midia: m.midia, autor: m.autor ?? "sistema",
    direcao: "saida", texto: m.texto, status: "fila",
    modelo: "modelo" in m ? m.modelo : null, parametros: "parametros" in m ? m.parametros : [],
  }).onConflictDoNothing({ target: mensagens.chave }).returning({ id: mensagens.id });
  return r.length > 0;
}

async function janelaAberta(contato: string) {
  const [m] = await db.select({ em: mensagens.criadoEm }).from(mensagens)
    .where(and(eq(mensagens.contato, contato), eq(mensagens.direcao, "entrada"), gt(mensagens.criadoEm, new Date(Date.now() - 24 * 3_600_000))))
    .orderBy(desc(mensagens.criadoEm)).limit(1);
  return !!m;
}

/** Envia até `max` mensagens pendentes. Retorna quantas tratou. */
export async function processarFila(max = 10) {
  // Queda no meio do envio: não reenviamos sozinhos para não duplicar mensagem ao cliente.
  await db.update(mensagens).set({ status: "erro", erro: "Envio interrompido; resultado incerto" })
    .where(and(eq(mensagens.status, "enviando"), lt(mensagens.proximaEm, new Date(Date.now() - 5 * 60_000))));
  await db.update(mensagens).set({ status: "expirada" })
    .where(and(eq(mensagens.status, "fila"), lt(mensagens.criadoEm, new Date(Date.now() - VALIDADE_MS))));

  let n = 0;
  while (n < max) {
    const [m] = await db.update(mensagens)
      .set({ status: "enviando", tentativas: sql`${mensagens.tentativas} + 1`, proximaEm: new Date() })
      .where(eq(mensagens.id, sql`(select id from mensagens where status = 'fila' and proxima_em <= now() order by id for update skip locked limit 1)`))
      .returning();
    if (!m) break;
    n++;
    if (!liberado(m.contato)) {
      await db.update(mensagens).set({ status: "simulada", enviadaEm: new Date(), erro: "Modo de teste: só sai para os números de WHATSAPP_TESTE" })
        .where(eq(mensagens.id, m.id));
      continue;
    }
    try {
      const p = provedor();
      const imagem = m.midia ? await lerArquivo(m.midia) : null;
      if (m.midia && !imagem) throw new ErroDefinitivo("Arquivo da foto não encontrado");
      const r = await p.enviar({ ...m, imagem, janelaAberta: await janelaAberta(m.contato) });
      const real = p.nome !== "simulado";
      await db.update(mensagens).set({
        status: real ? "enviada" : "simulada", externoId: r.id, enviadaEm: new Date(), erro: "",
        ...(real ? { texto: mascararLink(m.texto) } : {}), // no simulador o link precisa continuar clicável
      }).where(eq(mensagens.id, m.id));
      await db.insert(conversas).values({ contato: m.contato })
        .onConflictDoUpdate({ target: conversas.contato, set: { ultimaEm: new Date() } });
    } catch (e) {
      const desistir = e instanceof ErroDefinitivo || m.tentativas >= MAX_TENTATIVAS;
      await db.update(mensagens).set({
        status: desistir ? "erro" : "fila", erro: e instanceof Error ? e.message : String(e),
        proximaEm: new Date(Date.now() + 30_000 * 2 ** m.tentativas),
      }).where(eq(mensagens.id, m.id));
    }
  }
  return n;
}
