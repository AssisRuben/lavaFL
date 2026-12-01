import { createHash, randomBytes } from "node:crypto";
import { and, eq, gt, isNull, lt } from "drizzle-orm";
import { acessos, clientes, conversas, db, sessoesCliente, type Tx } from "@/db";
import { formataTelefone } from "./util";

// Contato = telefone ("5511...") ou "wa:<id>" quando o WhatsApp oculta o número.
export const ehTelefone = (c: string) => /^55\d{10,11}$/.test(c);
export const nomeDoContato = (c: string) => (ehTelefone(c) ? formataTelefone(c) : "Número oculto");
export const hashToken = (t: string) => createHash("sha256").update(t).digest("hex");

const MIN = 60_000;
export const LINK_MIN = 30;
const SESSAO_DIAS = 90;

/** Acha (ou cria) a conversa de quem escreveu, com ou sem telefone. */
export async function resolverContato(tx: Tx, r: { telefone: string | null; waId: string | null; nome: string }) {
  const porWa = r.waId ? (await tx.select().from(conversas).where(eq(conversas.waId, r.waId)))[0] : undefined;
  if (porWa) {
    const trocouNumero = r.telefone && ehTelefone(porWa.contato) && porWa.contato !== r.telefone;
    if (!trocouNumero) {
      if (r.telefone && !ehTelefone(porWa.contato)) await ligarTelefone(tx, porWa, r.telefone);
      if (r.nome) await tx.update(conversas).set({ nome: r.nome }).where(eq(conversas.contato, porWa.contato));
      return porWa.contato;
    }
    await tx.update(conversas).set({ waId: null }).where(eq(conversas.contato, porWa.contato));
  }
  const contato = r.telefone ?? `wa:${r.waId}`;
  await tx.insert(conversas).values({ contato, waId: r.waId, nome: r.nome }).onConflictDoUpdate({
    target: conversas.contato,
    set: { ultimaEm: new Date(), ...(r.waId ? { waId: r.waId } : {}), ...(r.nome ? { nome: r.nome } : {}) },
  });
  return contato;
}

/** O WhatsApp passou a informar o telefone de quem antes vinha oculto. */
async function ligarTelefone(tx: Tx, conv: { contato: string; clienteId: number | null }, telefone: string) {
  const [dono] = await tx.select({ id: clientes.id }).from(clientes).where(eq(clientes.telefone, telefone));
  if (dono && !conv.clienteId) await tx.update(conversas).set({ clienteId: dono.id }).where(eq(conversas.contato, conv.contato));
  if (!dono && conv.clienteId)
    await tx.update(clientes).set({ telefone }).where(and(eq(clientes.id, conv.clienteId), isNull(clientes.telefone)));
}

/** Cadastro ligado ao contato. Telefone vale mais que vínculo antigo: se a equipe trocar o número, o acesso acompanha. */
export async function clienteDoContato(tx: Tx, contato: string) {
  if (ehTelefone(contato)) return (await tx.select().from(clientes).where(eq(clientes.telefone, contato)))[0] ?? null;
  const [l] = await tx.select({ c: clientes }).from(conversas).innerJoin(clientes, eq(clientes.id, conversas.clienteId)).where(eq(conversas.contato, contato));
  return l?.c ?? null;
}

// ---------- Link de acesso ----------

export async function criarAcesso(tx: Tx, contato: string) {
  const token = randomBytes(24).toString("base64url");
  await tx.delete(acessos).where(lt(acessos.expiraEm, new Date(Date.now() - 24 * 60 * MIN)));
  await tx.insert(acessos).values({ tokenHash: hashToken(token), contato, expiraEm: new Date(Date.now() + LINK_MIN * MIN) });
  return `${(process.env.APP_URL || "http://localhost:3000").replace(/\/$/, "")}/a/${token}`;
}

/** Esconde o token em textos guardados: quem lê o painel não entra na conta do cliente. */
export const mascararLink = (t: string) => t.replace(/\/a\/[\w-]{20,}/g, "/a/•••");

export async function lerAcesso(token: string) {
  const [a] = await db.select({ contato: acessos.contato, nome: conversas.nome }).from(acessos)
    .leftJoin(conversas, eq(conversas.contato, acessos.contato))
    .where(and(eq(acessos.tokenHash, hashToken(token)), isNull(acessos.usadoEm), gt(acessos.expiraEm, new Date())));
  return a ?? null;
}

/** Troca o link por uma sessão. Só funciona uma vez, mesmo com dois toques ao mesmo tempo. */
export async function usarAcesso(token: string) {
  return db.transaction(async (tx) => {
    const [a] = await tx.update(acessos).set({ usadoEm: new Date() })
      .where(and(eq(acessos.tokenHash, hashToken(token)), isNull(acessos.usadoEm), gt(acessos.expiraEm, new Date()))).returning();
    if (!a) return null;
    const sessao = randomBytes(32).toString("base64url");
    const expiraEm = new Date(Date.now() + SESSAO_DIAS * 24 * 60 * MIN);
    await tx.delete(sessoesCliente).where(lt(sessoesCliente.expiraEm, new Date()));
    await tx.insert(sessoesCliente).values({ tokenHash: hashToken(sessao), contato: a.contato, expiraEm });
    return { sessao, expiraEm };
  });
}

export async function contatoDaSessao(sessao: string) {
  const [s] = await db.select({ contato: sessoesCliente.contato }).from(sessoesCliente)
    .where(and(eq(sessoesCliente.tokenHash, hashToken(sessao)), gt(sessoesCliente.expiraEm, new Date())));
  return s?.contato ?? null;
}

/** Derruba o acesso do cliente em todos os aparelhos e anula links pendentes. */
export async function encerrarSessoes(tx: Tx, contato: string) {
  await tx.delete(sessoesCliente).where(eq(sessoesCliente.contato, contato));
  await tx.delete(acessos).where(eq(acessos.contato, contato));
}
