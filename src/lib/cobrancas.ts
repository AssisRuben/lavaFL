import { randomInt } from "node:crypto";
import { and, asc, eq, gt, inArray, isNotNull, isNull, lt } from "drizzle-orm";
import { cobrancas, db, lancamentos, type Tx } from "@/db";
import type { Usuario } from "./auth";
import * as mp from "./mercadopago";
import { auditar, avisar, caixaAberto, contatoDaOrdem, cobrancaAtiva, estornar, lerConfig, pagoDe, travarOrdem } from "./ordens";
import { pixCopiaECola } from "./pix";
import { dataLocal } from "./tempo";
import { ErroNegocio, reais } from "./util";
import { passarParaEquipe } from "./whatsapp/entrada";
import { enfileirar } from "./whatsapp/fila";
import * as modelos from "./whatsapp/modelos";

type Cobranca = typeof cobrancas.$inferSelect;
type Origem = Cobranca["origem"];

const COBRAVEL = ["aguardando", "lavando", "acabamento", "pronto", "entregue"];
const ALFABETO = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
const txidAleatorio = () => Array.from({ length: 25 }, () => ALFABETO[randomInt(ALFABETO.length)]).join("");
const CRIANDO_MS = 60_000; // sem resposta nenhuma do Mercado Pago
const PREPARO_MS = 3 * 60_000; // pedido aceito, mas o código não sai
const espera = { codigoMs: 9_000, passoMs: 1_500 }; // quanto esperar o código antes de responder "está saindo"
export const ajustarEspera = (e: Partial<typeof espera>) => Object.assign(espera, e); // testes
const dormir = (ms: number) => new Promise((r) => setTimeout(r, ms));
const FALHA = "Não consegui gerar o Pix agora. Tente de novo em instantes.";

/** Há como cobrar por Pix? Mercado Pago (baixa automática) ou chave da loja (baixa manual). */
export const pixDisponivel = (cfg: { pixChave: string }) => mp.mpConfigurado() || !!cfg.pixChave;

/**
 * Pix com identificador aleatório e o valor em aberto. Reaproveita a cobrança ativa se o valor for o mesmo.
 * A chamada ao Mercado Pago fica fora da transação: reserva, cria lá, confirma aqui.
 * Pode voltar com status "criando": o Mercado Pago aceitou mas ainda processa. A rotina libera (e envia) quando sair.
 */
export async function gerarCobranca(ordemId: number, origem: Origem, u: Usuario | null, enviar: boolean): Promise<Cobranca> {
  if (enviar) await exigirContato(ordemId);
  let c: Cobranca & { nova?: boolean } = await reservar(ordemId, origem, u);
  if (c.status === "criando") c = c.nova ? await criarNoMercadoPago(c) : await esperarCriacao(c.id);
  if (!enviar) return c;
  if (c.status === "criando") {
    const [r] = await db.update(cobrancas).set({ enviarQuandoPronto: true }).where(and(eq(cobrancas.id, c.id), eq(cobrancas.status, "criando"))).returning();
    if (r) return r;
    [c] = await db.select().from(cobrancas).where(eq(cobrancas.id, c.id)); // saiu neste instante
    if (c.status !== "ativa") throw new ErroNegocio(FALHA);
  }
  await enviarCodigo(db, c);
  return c;
}

async function exigirContato(ordemId: number) {
  const o = await db.transaction((tx) => travarOrdem(tx, ordemId));
  if (!(await contatoDaOrdem(db, o)).contato) throw new ErroNegocio("Este cliente não tem WhatsApp cadastrado.");
}

async function enviarCodigo(tx: Tx, c: Cobranca) {
  const o = await travarOrdem(tx, c.ordemId);
  const { contato } = await contatoDaOrdem(tx, o);
  await enfileirar(tx, { contato, ordemId: o.id, texto: `Pix de ${reais(c.valorCents)}. Copie o código abaixo e cole no app do seu banco:` });
  await enfileirar(tx, { contato, ordemId: o.id, texto: c.codigo });
}

async function reservar(ordemId: number, origem: Origem, u: Usuario | null): Promise<Cobranca & { nova?: boolean }> {
  return db.transaction(async (tx) => {
    const o = await travarOrdem(tx, ordemId);
    if (!COBRAVEL.includes(o.status)) throw new ErroNegocio("O pagamento é liberado quando o veículo chega na loja.");
    const aberto = o.totalCents - (await pagoDe(tx, ordemId));
    if (aberto <= 0) throw new ErroNegocio("Este atendimento já está pago.");
    const cfg = await lerConfig(tx);
    if (!pixDisponivel(cfg)) throw new ErroNegocio("O Pix da loja ainda não foi configurado.");
    const provedor = mp.mpConfigurado() ? "mercadopago" as const : "estatico" as const;

    const [c] = await tx.select().from(cobrancas).where(and(eq(cobrancas.ordemId, ordemId), inArray(cobrancas.status, ["ativa", "criando"])));
    if (c) {
      const vencida = c.expiraEm && c.expiraEm.getTime() < Date.now() + 10 * 60_000; // perto de vencer não vale a pena mandar
      const travada = c.status === "criando" && c.criadoEm.getTime() < Date.now() - (c.mpOrderId ? PREPARO_MS : CRIANDO_MS);
      if (c.valorCents === aberto && c.provedor === provedor && !vencida && !travada) return c;
      await tx.update(cobrancas).set({ status: travada ? "falhou" : "cancelada" }).where(eq(cobrancas.id, c.id));
    }
    const txid = txidAleatorio();
    const estatico = provedor === "estatico";
    const [n] = await tx.insert(cobrancas).values({
      ordemId, txid, valorCents: aberto, origem, provedor, status: estatico ? "ativa" : "criando", mpEncerrada: estatico,
      codigo: estatico ? pixCopiaECola({ chave: cfg.pixChave, nome: cfg.nome, cidade: cfg.pixCidade, cents: aberto, txid }) : "",
      expiraEm: estatico ? null : new Date(Date.now() + mp.VALIDADE_HORAS * 3_600_000),
    }).returning();
    await auditar(tx, u, "pix_gerado", `OS ${ordemId}`, { valor: aberto, txid, origem, provedor });
    return { ...n, nova: true };
  });
}

/** Chave de reserva: o cliente não fica sem pagar, só que a baixa volta a ser manual. */
async function usarReserva(c: Cobranca): Promise<Cobranca | null> {
  const cfg = await lerConfig();
  if (!cfg.pixChave) return null;
  return db.transaction(async (tx) => {
    await travarOrdem(tx, c.ordemId);
    const [velha] = await tx.update(cobrancas).set({ status: "falhou", mpEncerrada: !c.mpOrderId }).where(and(eq(cobrancas.id, c.id), eq(cobrancas.status, "criando"))).returning();
    if (!velha) return null;
    const txid = txidAleatorio();
    const [n] = await tx.insert(cobrancas).values({
      ordemId: c.ordemId, txid, valorCents: c.valorCents, origem: c.origem, provedor: "estatico", mpEncerrada: true,
      codigo: pixCopiaECola({ chave: cfg.pixChave, nome: cfg.nome, cidade: cfg.pixCidade, cents: c.valorCents, txid }),
    }).returning();
    return n;
  });
}

async function criarNoMercadoPago(c: Cobranca): Promise<Cobranca> {
  let o: mp.OrderMP | undefined;
  try {
    for (let t = 0; !o; t++) {
      try {
        o = await mp.criarPix({ cents: c.valorCents, txid: c.txid });
      } catch (e) {
        const repetir = e instanceof mp.ErroMP && (e.status === 429 || e.status === 423 || e.status >= 500);
        if (!repetir || t >= 2) throw e;
        await dormir(500 * (t + 1));
      }
    }
  } catch (e) {
    console.error("[mercado pago] criar:", e instanceof Error ? e.message : e);
    const reserva = await usarReserva(c);
    if (reserva) return reserva;
    // Sem id do pedido ninguém chega a ver o código; se ele existir lá, vence sozinho.
    await db.update(cobrancas).set({ status: "falhou", mpEncerrada: true }).where(and(eq(cobrancas.id, c.id), eq(cobrancas.status, "criando")));
    if (e instanceof mp.ErroMP && c.origem === "painel") {
      if (e.codigo === "conta_real") throw new ErroNegocio("Modo de teste ligado, mas o token do Mercado Pago é de uma conta real. Nenhuma cobrança foi criada.");
      if (e.status === 401 || e.status === 403) throw new ErroNegocio("O Mercado Pago recusou a credencial. Confira o MP_ACCESS_TOKEN no servidor.");
    }
    throw new ErroNegocio(FALHA);
  }

  // Guarda o id já: daqui em diante a rotina de fundo acompanha este pedido aconteça o que acontecer.
  [c] = await db.update(cobrancas).set({ mpOrderId: o.id }).where(eq(cobrancas.id, c.id)).returning();
  const limite = Date.now() + espera.codigoMs;
  for (;;) {
    await aplicar(c.id, o);
    [c] = await db.select().from(cobrancas).where(eq(cobrancas.id, c.id));
    if (c.status === "ativa") return c;
    if (c.status === "paga") throw new ErroNegocio("Este atendimento já está pago.");
    if (c.status === "cancelada") throw new ErroNegocio("O valor mudou agora. Gere o Pix de novo.");
    if (c.status !== "criando") throw new ErroNegocio(FALHA);
    if (Date.now() >= limite) break;
    await dormir(espera.passoMs);
    o = await mp.buscarOrder(o.id).catch((): mp.OrderMP => o!); // oscilação na consulta não derruba o pedido
  }
  console.warn(`[mercado pago] pedido ${o.id} ainda sem código (${o.status}/${o.status_detail})`);
  return (await usarReserva(c)) ?? c;
}

/** Outra pessoa pediu o mesmo Pix ao mesmo tempo: aproveita o que ela está criando. */
async function esperarCriacao(id: number): Promise<Cobranca> {
  const limite = Date.now() + espera.codigoMs + 8_000;
  for (;;) {
    const [c] = await db.select().from(cobrancas).where(eq(cobrancas.id, id));
    if (c.status === "ativa") return c;
    if (c.status !== "criando") break;
    if (Date.now() >= limite || (c.mpOrderId && c.criadoEm.getTime() < Date.now() - espera.codigoMs - 2_000)) return c; // segue em preparo
    await dormir(400);
  }
  throw new ErroNegocio(FALHA);
}

// ---------- Confirmação pelo Mercado Pago ----------

/** Consulta o pedido na fonte e aplica o resultado. Pode ser chamada quantas vezes for: não dá baixa em dobro. */
export async function sincronizar(c: Pick<Cobranca, "id" | "mpOrderId" | "txid">) {
  if (!c.mpOrderId) return null;
  const o = await mp.buscarOrder(c.mpOrderId);
  if (o.external_reference && o.external_reference !== c.txid) {
    console.error(`[mercado pago] pedido ${c.mpOrderId} não é da cobrança ${c.id}`);
    return null;
  }
  await aplicar(c.id, o);
  return o;
}

async function alertarDono(chave: string, texto: string) {
  const { telefoneDono } = await lerConfig();
  if (telefoneDono) await enfileirar(db, { contato: telefoneDono, chave, texto });
}

async function aplicar(id: number, o: mp.OrderMP) {
  const alerta = await db.transaction(async (tx) => {
    const [ref] = await tx.select({ ordemId: cobrancas.ordemId }).from(cobrancas).where(eq(cobrancas.id, id));
    const ordem = await travarOrdem(tx, ref.ordemId);
    const [c] = await tx.select().from(cobrancas).where(eq(cobrancas.id, id)).for("update");
    const alvo = `OS ${ordem.id}`;
    const s = mp.situacao(o);

    if (s === "paga") {
      const voltou = c.status === "contestada"; // disputa resolvida a favor da loja
      if (voltou) await tx.update(cobrancas).set({ status: "paga", mpEncerrada: true }).where(eq(cobrancas.id, id));
      if (["paga", "devolvida", "contestada"].includes(c.status)) return null;
      const valor = mp.valorPago(o) ?? c.valorCents;
      const aberto = ordem.totalCents - (await pagoDe(tx, ordem.id));
      const { taxaPix } = await lerConfig(tx);
      // Pix cai na conta, não na gaveta: entra mesmo com o caixa fechado.
      const [l] = await tx.insert(lancamentos).values({
        tipo: "receita", categoria: "Lavagens", descricao: `${alvo} (Mercado Pago)`, valorCents: valor, taxaCents: Math.round((valor * taxaPix) / 10_000),
        forma: "pix", data: dataLocal(), ordemId: ordem.id, caixaId: (await caixaAberto(tx))?.id, cobrancaId: id,
      }).onConflictDoNothing({ target: lancamentos.cobrancaId }).returning();
      await tx.update(cobrancas).set({ status: "paga", mpEncerrada: true }).where(eq(cobrancas.id, id));
      if (!l) return null;
      await tx.update(cobrancas).set({ status: "cancelada" })
        .where(and(eq(cobrancas.ordemId, ordem.id), inArray(cobrancas.status, ["ativa", "criando"])));
      await avisar(tx, ordem, "pagamento", `pagamento:${l.id}`, () => modelos.pagamento(reais(valor), "pix", aberto > valor ? reais(aberto - valor) : null));
      await auditar(tx, null, "pix_confirmado", alvo, { valor, order: o.id });
      return valor > aberto ? { chave: `pix-a-mais:${id}`, texto: `Atenção: a ${alvo} recebeu ${reais(valor - Math.max(0, aberto))} a mais por Pix. Confira e devolva se for o caso.` } : null;
    }
    if (s === "devolvida") {
      if (c.status === "devolvida") return null;
      await tx.update(cobrancas).set({ status: "devolvida", mpEncerrada: true }).where(eq(cobrancas.id, id));
      const [l] = await tx.update(lancamentos).set({ estornadoEm: new Date(), estornoMotivo: "Devolvido no Mercado Pago" })
        .where(and(eq(lancamentos.cobrancaId, id), isNull(lancamentos.estornadoEm))).returning();
      await auditar(tx, null, "pix_devolvido", alvo, { order: o.id });
      return l ? { chave: `pix-devolvido:${id}`, texto: `O Pix de ${reais(l.valorCents)} da ${alvo} foi devolvido no Mercado Pago. O valor voltou a ficar em aberto.` } : null;
    }
    if (s === "contestada") {
      if (c.status === "contestada") return null;
      await tx.update(cobrancas).set({ status: "contestada" }).where(eq(cobrancas.id, id));
      await auditar(tx, null, "pix_contestado", alvo, { order: o.id });
      return { chave: `pix-contestado:${id}`, texto: `O Pix da ${alvo} está em contestação no Mercado Pago. Veja no painel deles.` };
    }
    if (c.status === "criando") {
      const codigo = mp.codigoDe(o);
      if (s === "aguardando" && codigo) {
        const [pronta] = await tx.update(cobrancas).set({ status: "ativa", codigo, ticketUrl: mp.ticketDe(o), enviarQuandoPronto: false }).where(eq(cobrancas.id, id)).returning();
        if (c.enviarQuandoPronto) await enviarCodigo(tx, pronta);
        return null;
      }
      if (s === "encerrada" || c.criadoEm.getTime() < Date.now() - PREPARO_MS) return desistir(tx, c, s === "encerrada");
      return null;
    }
    if (s === "encerrada")
      await tx.update(cobrancas).set({ mpEncerrada: true, ...(["ativa", "criando"].includes(c.status) ? { status: "expirada" as const } : {}) }).where(eq(cobrancas.id, id));
    return null;
  });
  if (alerta) await alertarDono(alerta.chave, alerta.texto);
}

/** O código não saiu. Quem estava esperando no WhatsApp recebe um recado e a equipe é chamada. */
async function desistir(tx: Tx, c: Cobranca, encerrada: boolean) {
  await tx.update(cobrancas).set({ status: "falhou", mpEncerrada: encerrada, enviarQuandoPronto: false }).where(eq(cobrancas.id, c.id));
  if (!c.enviarQuandoPronto) return null;
  const { contato } = await contatoDaOrdem(tx, await travarOrdem(tx, c.ordemId));
  await enfileirar(tx, { contato, ordemId: c.ordemId, chave: `pix-falhou:${c.id}`, texto: `O Pix de ${reais(c.valorCents)} não saiu, desculpa a demora. Já chamei a equipe pra resolver com você por aqui.` });
  if (contato) await passarParaEquipe(contato, `Pix de ${reais(c.valorCents)} da OS ${c.ordemId} não saiu no Mercado Pago`, tx);
  return null;
}

/** Aviso do Mercado Pago: o conteúdo não é usado, só serve de gatilho para consultar. */
export async function aoNotificar(orderId: string) {
  const [c] = await db.select().from(cobrancas).where(eq(cobrancas.mpOrderId, orderId));
  if (c) await sincronizar(c);
}

/** Confere agora a cobrança em aberto da ordem. Retorna se ela ficou paga. */
export async function verificarPagamento(ordemId: number) {
  const c = await cobrancaAtiva(db, ordemId);
  if (c?.provedor === "mercadopago") await sincronizar(c);
  const o = await db.transaction(async (tx) => ({ total: (await travarOrdem(tx, ordemId)).totalCents, pago: await pagoDe(tx, ordemId) }));
  return o.pago >= o.total;
}

const g = globalThis as unknown as { __mpVolta?: number };

/**
 * Rotina de fundo: cobre aviso que não chegou (e o computador local, onde ele nunca chega) e cancela lá o que foi
 * cancelado aqui. Recentes a cada volta; as demais de tempos em tempos.
 */
export async function reconciliar() {
  if (!mp.mpConfigurado()) return;
  const volta = (g.__mpVolta = (g.__mpVolta ?? 0) + 1);
  await db.update(cobrancas).set({ status: "falhou", mpEncerrada: true })
    .where(and(eq(cobrancas.status, "criando"), lt(cobrancas.criadoEm, new Date(Date.now() - 2 * CRIANDO_MS)), isNull(cobrancas.mpOrderId)));

  const pendentes = await db.select().from(cobrancas).where(and(
    eq(cobrancas.provedor, "mercadopago"), eq(cobrancas.mpEncerrada, false), isNotNull(cobrancas.mpOrderId),
    volta % 12 === 0 ? undefined : gt(cobrancas.criadoEm, new Date(Date.now() - 30 * 60_000)),
  )).orderBy(asc(cobrancas.id)).limit(50);

  for (const c of pendentes) {
    if (c.expiraEm && c.expiraEm.getTime() < Date.now() - 7 * 24 * 3_600_000) { // vencida há uma semana e sem desfecho: desiste
      await db.update(cobrancas).set({ mpEncerrada: true, ...(c.status === "ativa" ? { status: "expirada" as const } : {}) }).where(eq(cobrancas.id, c.id));
      continue;
    }
    try {
      const o = await sincronizar(c);
      // Cancelar lá é assíncrono (fica "in_review"): pede só enquanto dá para pedir e depois acompanha.
      if ((c.status === "cancelada" || c.status === "falhou") && o && ["created", "action_required"].includes(o.status)) {
        await mp.cancelarOrder(c.mpOrderId!, c.txid).catch((e) => {
          if (!(e instanceof mp.ErroMP && e.status >= 400 && e.status < 500)) throw e; // 4xx: ainda não dá ou já mudou; a próxima volta vê
        });
      }
    } catch (e) {
      if (e instanceof mp.ErroMP && e.status === 404) await db.update(cobrancas).set({ mpEncerrada: true }).where(eq(cobrancas.id, c.id));
      else console.error(`[mercado pago] cobrança ${c.id}:`, e instanceof Error ? e.message : e);
    }
  }
}

/** Estorno com devolução real: se o Pix entrou pelo Mercado Pago, o dinheiro volta ao cliente por lá. */
export async function estornarComDevolucao(lancId: number, motivo: string, u: Usuario) {
  if (!motivo) throw new ErroNegocio("Informe o motivo do estorno.");
  const [l] = await db.select().from(lancamentos).where(eq(lancamentos.id, lancId));
  const [c] = l?.cobrancaId ? await db.select().from(cobrancas).where(eq(cobrancas.id, l.cobrancaId)) : [];
  if (!c?.mpOrderId || l.estornadoEm) return estornar(lancId, motivo, u);
  if (!mp.mpConfigurado()) throw new ErroNegocio("Configure o Mercado Pago para devolver este Pix.");
  try {
    await mp.devolverOrder(c.mpOrderId, c.txid);
  } catch (e) {
    if (!(e instanceof mp.ErroMP && ["order_already_refunded", "idempotency_key_already_used"].includes(e.codigo))) {
      console.error("[mercado pago] devolver:", e instanceof Error ? e.message : e);
      const incerto = e instanceof mp.ErroMP && (e.status === 0 || e.status >= 500);
      if (incerto) await sincronizar(c).catch(() => {}); // pode ter devolvido sem conseguir responder
      const [depois] = await db.select({ status: cobrancas.status }).from(cobrancas).where(eq(cobrancas.id, c.id));
      if (depois.status === "devolvida") return;
      throw new ErroNegocio(incerto
        ? "O Mercado Pago não respondeu. Confira no painel deles antes de tentar de novo."
        : "O Mercado Pago não aceitou a devolução. Nada foi alterado; veja o motivo no painel deles.");
    }
  }
  await estornar(lancId, motivo, u, true);
  await db.update(cobrancas).set({ status: "devolvida", mpEncerrada: true }).where(eq(cobrancas.id, c.id));
}
