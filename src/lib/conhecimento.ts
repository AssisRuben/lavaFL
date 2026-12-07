import { and, asc, desc, eq, ne, sql, type AnyColumn } from "drizzle-orm";
import { conhecimento, db } from "@/db";
import { ErroNegocio } from "./util";

// Base de conhecimento do agente (o "R" do RAG): perguntas e respostas da loja, achadas pela busca
// de texto do Postgres em português. Para algumas dezenas de respostas não precisa de vetores.

const COM = "áàâãäéèêëíìîïóòôõöúùûüç";
const SEM = "aaaaaeeeeiiiiooooouuuuc";
const MAX_PENDENTES = 200; // contém abuso: ninguém responde mais que isso

/** Minúsculas, sem acento e sem as palavras de conversa que não ajudam a achar a resposta. */
export function normalizar(s: string) {
  return s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "")
    .replace(/\b(oi|ola|opa|bom dia|boa tarde|boa noite|por favor|obrigad[oa]|vc|vcs|voce|voces|gostaria de saber|queria saber)\b/g, " ")
    .replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

/** Num lava-jato quase toda pergunta fala de lavar e de carro: essas palavras não ajudam a achar a resposta certa. */
function termosDeBusca(s: string) {
  const n = normalizar(s);
  const sem = n.replace(/\b(lav\w*|carros?|motos?|veiculos?|automove\w*)\b/g, " ").replace(/\s+/g, " ").trim();
  return sem || n; // pergunta só com essas palavras ("lavam carro?") busca com elas mesmo
}

const semAcento = (c: AnyColumn) => sql`translate(lower(${c}), ${COM}, ${SEM})`;
const documento = sql`setweight(to_tsvector('portuguese', ${semAcento(conhecimento.pergunta)}), 'A') || setweight(to_tsvector('portuguese', ${semAcento(conhecimento.resposta)}), 'B')`;

/**
 * As respostas mais parecidas com a pergunta. Basta uma palavra em comum (OU): quem decide se a
 * resposta serve é o agente, que lê a pergunta e a resposta encontradas.
 */
export async function buscarConhecimento(texto: string, limite = 3) {
  const termo = termosDeBusca(texto).slice(0, 300);
  if (!termo) return [];
  const consulta = sql`replace(plainto_tsquery('portuguese', ${termo})::text, '&', '|')::tsquery`;
  const nota = sql<number>`ts_rank(${documento}, ${consulta})`;
  return db.select({ id: conhecimento.id, pergunta: conhecimento.pergunta, resposta: conhecimento.resposta, nota })
    .from(conhecimento).where(and(ne(conhecimento.resposta, ""), sql`${documento} @@ ${consulta}`))
    .orderBy(desc(nota), desc(conhecimento.atualizadoEm)).limit(limite);
}

/** Dúvida que o agente não soube responder: fica para a loja. A mesma pergunta só soma uma vez a mais. */
export async function anotarDuvida(texto: string) {
  const pergunta = texto.replace(/\s+/g, " ").trim().slice(0, 300);
  if (normalizar(pergunta).length < 3) return;
  await db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(77002)`); // duas conversas ao mesmo tempo não duplicam
    const pendentes = await tx.select({ id: conhecimento.id, pergunta: conhecimento.pergunta }).from(conhecimento).where(eq(conhecimento.resposta, ""));
    const ja = pendentes.find((p) => normalizar(p.pergunta) === normalizar(pergunta));
    if (ja) await tx.update(conhecimento).set({ vezes: sql`${conhecimento.vezes} + 1`, atualizadoEm: new Date() }).where(eq(conhecimento.id, ja.id));
    else if (pendentes.length < MAX_PENDENTES) await tx.insert(conhecimento).values({ pergunta, vezes: 1 });
  });
}

export async function listarConhecimento() {
  const todos = await db.select().from(conhecimento).orderBy(desc(conhecimento.vezes), asc(conhecimento.pergunta));
  return { pendentes: todos.filter((c) => !c.resposta), respostas: todos.filter((c) => c.resposta) };
}

export async function salvarConhecimento(d: { id?: number; pergunta: string; resposta: string }) {
  const pergunta = d.pergunta.trim(), resposta = d.resposta.trim();
  if (!pergunta) throw new ErroNegocio("Escreva a pergunta.");
  if (!resposta) throw new ErroNegocio("Escreva a resposta.");
  if (d.id) {
    const r = await db.update(conhecimento).set({ pergunta, resposta, atualizadoEm: new Date() }).where(eq(conhecimento.id, d.id)).returning();
    if (!r.length) throw new ErroNegocio("Essa pergunta não existe mais.");
  } else await db.insert(conhecimento).values({ pergunta, resposta });
}

export const excluirConhecimento = (id: number) => db.delete(conhecimento).where(eq(conhecimento.id, id));
