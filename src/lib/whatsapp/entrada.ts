import { and, eq, gt, inArray } from "drizzle-orm";
import { config, conversas, db, mensagens, type Tx } from "@/db";
import { salvarJpeg } from "../arquivos";
import { mascararLink, resolverContato } from "../contatos";
import { telefoneBR } from "../util";
import { liberado, provedor } from "./provedores";

export type Recebida = {
  id: string; telefone: string | null; waId: string | null; nome: string; texto: string; minha: boolean;
  /** Referência para baixar a imagem, ou o próprio conteúdo. */
  imagem?: { ref?: string; base64?: string };
};

const PAUSA_MS = 12 * 3_600_000; // quando uma pessoa da equipe assume, o agente fica quieto
const ESPERA_MS = 4_000; // junta mensagens picadas numa resposta só

const ROTULO: Record<string, string> = {
  audioMessage: "[áudio]", audio: "[áudio]", videoMessage: "[vídeo]", video: "[vídeo]", documentMessage: "[documento]", document: "[documento]",
  stickerMessage: "[figurinha]", sticker: "[figurinha]", locationMessage: "[localização]", location: "[localização]", imageMessage: "[foto]", image: "[foto]",
};

/** Evento da Evolution (v2) → mensagem. null = ignorar (grupo, status, reação, outro evento). */
export function lerEvolution(b: any): Recebida | null {
  if (String(b?.event ?? "").toLowerCase().replace("_", ".") !== "messages.upsert") return null;
  const d = Array.isArray(b.data) ? b.data[0] : b.data;
  const k = d?.key;
  if (!k?.id || typeof k.remoteJid !== "string" || !/@(s\.whatsapp\.net|lid)$/.test(k.remoteJid)) return null;
  const m = d.message ?? {};
  if (m.reactionMessage || m.protocolMessage) return null;
  // Contatos com número oculto chegam como @lid; o telefone real, quando vem, está em campo à parte.
  const jids: string[] = [k.remoteJid, k.remoteJidAlt, k.senderPn].filter((j) => typeof j === "string");
  const jidTel = jids.find((j) => j.endsWith("@s.whatsapp.net"));
  const telefone = jidTel ? telefoneBR(jidTel.split("@")[0].split(":")[0]) : null;
  const waId = jids.find((j) => j.endsWith("@lid")) ?? null;
  if (!telefone && !waId) return null; // número estrangeiro
  const texto = m.conversation ?? m.extendedTextMessage?.text ?? (m.imageMessage?.caption || ROTULO[d.messageType] || "[mensagem]");
  return {
    id: k.id, telefone, waId, nome: k.fromMe ? "" : String(d.pushName ?? "").slice(0, 80), texto: String(texto).slice(0, 4000), minha: !!k.fromMe,
    ...(m.imageMessage ? { imagem: { ref: k.id, base64: typeof m.base64 === "string" ? m.base64 : undefined } } : {}),
  };
}

/** Evento da API oficial → mensagens. */
export function lerOficial(b: any): Recebida[] {
  const saida: Recebida[] = [];
  for (const e of b?.entry ?? []) for (const c of e.changes ?? []) {
    if (c.field !== "messages") continue;
    for (const m of c.value?.messages ?? []) {
      if (!m.id || m.type === "reaction") continue;
      const telefone = telefoneBR(String(m.from ?? ""));
      const waId: string | null = typeof m.from_user_id === "string" ? m.from_user_id : null;
      if (!telefone && !waId) continue;
      const contato = (c.value.contacts ?? []).find((x: any) => (waId && x.user_id === waId) || (m.from && x.wa_id === m.from));
      const texto = m.text?.body ?? m.button?.text ?? (m.image?.caption || ROTULO[m.type] || "[mensagem]");
      saida.push({
        id: m.id, telefone, waId, minha: false, texto: String(texto).slice(0, 4000), nome: String(contato?.profile?.name ?? "").slice(0, 80),
        ...(m.image?.id ? { imagem: { ref: String(m.image.id) } } : {}),
      });
    }
  }
  return saida;
}

async function guardarImagem(r: Recebida) {
  if (!r.imagem || r.minha) return null;
  try {
    const buf = r.imagem.base64 ? Buffer.from(r.imagem.base64, "base64") : r.imagem.ref ? await provedor().baixarImagem(r.imagem.ref) : null;
    return buf ? await salvarJpeg(buf, "wpp") : null;
  } catch (e) {
    console.error("[whatsapp] foto não baixada:", e instanceof Error ? e.message : e);
    return null; // a mensagem entra mesmo sem a foto
  }
}

/** Registra a mensagem e agenda a resposta. O agente roda depois, para o webhook responder rápido. */
export async function receber(r: Recebida) {
  if (!liberado(r.telefone)) return; // modo de teste: os demais contatos do número não são atendidos
  const [repetida] = await db.select({ id: mensagens.id }).from(mensagens).where(eq(mensagens.externoId, r.id));
  if (repetida) return;
  const contato = await db.transaction((tx) => resolverContato(tx, r));

  if (r.minha) {
    // Eco de mensagem que o próprio sistema enviou x resposta digitada por alguém no aparelho.
    const [eco] = await db.select({ id: mensagens.id }).from(mensagens).where(and(
      eq(mensagens.contato, contato), eq(mensagens.direcao, "saida"), inArray(mensagens.texto, [r.texto, mascararLink(r.texto)]),
      gt(mensagens.criadoEm, new Date(Date.now() - 6 * 3_600_000)),
    )).limit(1);
    if (eco) return;
  }
  const midia = await guardarImagem(r);
  const [nova] = await db.insert(mensagens).values({
    contato, direcao: r.minha ? "saida" : "entrada", autor: r.minha ? "equipe" : "cliente", texto: r.texto, midia, externoId: r.id,
    status: r.minha ? "enviada" : "recebida", enviadaEm: r.minha ? new Date() : null,
  }).onConflictDoNothing({ target: mensagens.externoId }).returning();
  if (!nova) return; // webhook repetido

  const agora = Date.now();
  if (r.minha) {
    await db.update(conversas).set({
      ultimaEm: new Date(), aguardandoHumano: false, motivoHumano: "", responderEm: null, botPausadoAte: new Date(agora + PAUSA_MS),
    }).where(eq(conversas.contato, contato));
    return;
  }
  const [[conversa], [cfg]] = await Promise.all([db.select().from(conversas).where(eq(conversas.contato, contato)), db.select().from(config)]);
  const pausado = !cfg.botAtivo || (conversa.botPausadoAte && conversa.botPausadoAte.getTime() > agora);
  await db.update(conversas).set({
    ultimaEm: new Date(), ...(pausado ? { aguardandoHumano: true } : { responderEm: new Date(agora + ESPERA_MS), tentativas: 0 }),
  }).where(eq(conversas.contato, contato));
}

/**
 * Pede uma resposta da equipe sem tirar o agente da conversa: ele segue atendendo o resto
 * (agendar, preços) enquanto alguém confirma a dúvida. Quando a pessoa da equipe responde, o agente se cala.
 */
export async function pedirAjudaDaEquipe(contato: string, motivo: string) {
  await db.update(conversas).set({ aguardandoHumano: true, motivoHumano: motivo.slice(0, 200) }).where(eq(conversas.contato, contato));
}

/** Passa a conversa para a equipe e silencia o agente. */
export async function passarParaEquipe(contato: string, motivo: string, tx: Tx = db) {
  await tx.update(conversas).set({ aguardandoHumano: true, motivoHumano: motivo.slice(0, 200), botPausadoAte: new Date(Date.now() + PAUSA_MS) })
    .where(eq(conversas.contato, contato));
}
