import { and, asc, count, desc, eq, gt, gte, inArray, isNotNull, isNull, lt, or, sql } from "drizzle-orm";
import {
  auditoria, bloqueios, caixas, clientes, cobrancas, config, db, fotos, lancamentos, mensagens, ordemItens, ordens, servicoPrecos, servicos, veiculos,
  type Forma, type Porte, type Status, type Tx, type Vistoria,
} from "@/db";
import { avisoLigado, type TipoAviso } from "./avisos";
import { dataHora, dataLocal, diaSemana, horaLocal, instante, limitesDia, somaDias } from "./tempo";
import { DESFAZIVEIS, ErroNegocio, FORMAS, reais } from "./util";
import { horariosLivres, ocupacaoDe, proximaVaga, type Ocupacao } from "./vagas";
import { enfileirar } from "./whatsapp/fila";
import { liberado } from "./whatsapp/provedores";
import * as modelos from "./whatsapp/modelos";
import type { Usuario } from "./auth";

const ATIVOS: Status[] = ["agendado", "aguardando", "lavando", "acabamento"];

export const TRANSICOES: Record<Status, Status[]> = {
  agendado: ["aguardando", "faltou", "cancelado"],
  faltou: ["aguardando"],
  aguardando: ["lavando", "cancelado"],
  lavando: ["acabamento", "pronto", "aguardando"],
  acabamento: ["pronto", "lavando"],
  pronto: ["entregue", "acabamento"],
  entregue: [],
  cancelado: [],
};

export async function lerConfig(tx: Tx = db) {
  const [c] = await tx.select().from(config);
  return c;
}

export async function auditar(tx: Tx, u: Usuario | null, acao: string, alvo = "", detalhes: Record<string, unknown> = {}) {
  await tx.insert(auditoria).values({ usuarioId: u?.id, acao, alvo, detalhes });
}

/** Serializa quem mexe na agenda, para dois clientes não pegarem a mesma vaga. */
const travarAgenda = (tx: Tx) => tx.execute(sql`select pg_advisory_xact_lock(77001)`);

async function ocupacoes(tx: Tx, agora: number, ate?: Date): Promise<Ocupacao[]> {
  const linhas = await tx.select({
    status: ordens.status, inicioPrevisto: ordens.inicioPrevisto, inicioEm: ordens.inicioEm, duracaoMin: ordens.duracaoMin,
  }).from(ordens).where(and(
    inArray(ordens.status, ATIVOS),
    // agendamento antigo esquecido não deve segurar box
    or(sql`${ordens.status} <> 'agendado'`, gt(ordens.inicioPrevisto, new Date(agora - 12 * 3_600_000))),
    ate ? lt(ordens.inicioPrevisto, ate) : undefined,
  ));
  return linhas.map((l) => ocupacaoDe(l, agora)).filter((o) => o !== null);
}

export async function itensPara(tx: Tx, porte: Porte, ids: number[], online = false) {
  const unicos = [...new Set(ids)];
  if (!unicos.length) throw new ErroNegocio("Escolha ao menos um serviço.");
  const linhas = await tx.select({
    servicoId: servicos.id, descricao: servicos.nome, adicional: servicos.adicional,
    precoCents: servicoPrecos.precoCents, duracaoMin: servicoPrecos.duracaoMin,
  }).from(servicos).innerJoin(servicoPrecos, and(eq(servicoPrecos.servicoId, servicos.id), eq(servicoPrecos.porte, porte)))
    .where(and(inArray(servicos.id, unicos), eq(servicos.ativo, true), online ? eq(servicos.online, true) : undefined))
    .orderBy(servicos.adicional, servicos.ordem);
  if (linhas.length !== unicos.length) throw new ErroNegocio("Um dos serviços não está disponível para este porte.");
  if (online && linhas.filter((l) => !l.adicional).length !== 1) throw new ErroNegocio("Escolha um serviço principal.");
  return linhas;
}

export async function horariosDoDia(tx: Tx, data: string, duracaoMin: number, opts: { publico: boolean; agora?: number }) {
  const cfg = await lerConfig(tx);
  const agora = opts.agora ?? Date.now();
  const hoje = dataLocal(new Date(agora));
  if (data < hoje || (opts.publico && data > somaDias(hoje, cfg.diasAgenda))) return [];
  const h = cfg.horarios[diaSemana(data)];
  if (!h) return [];
  const [fechado] = await tx.select().from(bloqueios).where(eq(bloqueios.data, data));
  if (fechado) return [];
  const [, fimDia] = limitesDia(data);
  return horariosLivres({
    abre: instante(data, h.abre).getTime(), fecha: instante(data, h.fecha).getTime(),
    passoMin: cfg.intervaloMin, duracaoMin, boxes: cfg.boxes, ocup: await ocupacoes(tx, agora, fimDia),
    aPartirDe: agora + (opts.publico ? cfg.antecedenciaMin * 60_000 : 0),
  }).map((t) => horaLocal(new Date(t)));
}

async function acharOuCriarCliente(tx: Tx, nome: string, telefone: string | null) {
  if (telefone) {
    await tx.insert(clientes).values({ nome, telefone }).onConflictDoNothing({ target: clientes.telefone });
    const [c] = await tx.select().from(clientes).where(eq(clientes.telefone, telefone));
    return c;
  }
  const [c] = await tx.insert(clientes).values({ nome }).returning();
  return c;
}

export type NovaOrdem = {
  nome: string; telefone: string | null; placa: string; porte: Porte; modelo: string; cor: string;
  servicoIds: number[]; obs: string; clienteId?: number;
  /** Cliente já identificado pelo WhatsApp: `clienteId` é confiável mesmo sem usuário da equipe. */
  verificado?: "site" | "whatsapp";
} & ({ tipo: "agora" } | { tipo: "agendado"; data: string; hora: string });

export async function criarOrdem(n: NovaOrdem, u: Usuario | null, agora = Date.now()) {
  const publico = !u;
  return db.transaction(async (tx) => {
    await travarAgenda(tx);
    const itens = await itensPara(tx, n.porte, n.servicoIds, publico);
    const duracaoMin = itens.reduce((s, i) => s + i.duracaoMin, 0);
    const subtotal = itens.reduce((s, i) => s + i.precoCents, 0);

    let inicio: Date;
    if (n.tipo === "agendado") {
      const livres = await horariosDoDia(tx, n.data, duracaoMin, { publico, agora });
      if (!livres.includes(n.hora)) throw new ErroNegocio("Esse horário acabou de ser ocupado. Escolha outro.");
      inicio = instante(n.data, n.hora);
    } else {
      const cfg = await lerConfig(tx);
      inicio = new Date(proximaVaga(await ocupacoes(tx, agora), agora, duracaoMin, cfg.boxes));
    }

    let cliente = n.clienteId && (u || n.verificado) ? (await tx.select().from(clientes).where(eq(clientes.id, n.clienteId)))[0] : undefined;
    if (u && cliente && n.telefone && n.telefone !== cliente.telefone) {
      // Balcão informou telefone novo: completa o cadastro se estava vazio; senão é outra pessoa.
      cliente = cliente.telefone === null && !(await tx.select().from(clientes).where(eq(clientes.telefone, n.telefone)))[0]
        ? (await tx.update(clientes).set({ telefone: n.telefone }).where(eq(clientes.id, cliente.id)).returning())[0]
        : undefined;
    }
    cliente ??= await acharOuCriarCliente(tx, n.nome, n.telefone);

    if (publico) {
      const [{ n: futuros }] = await tx.select({ n: count() }).from(ordens)
        .where(and(eq(ordens.clienteId, cliente.id), eq(ordens.status, "agendado"), gt(ordens.inicioPrevisto, new Date(agora))));
      if (futuros >= 2) throw new ErroNegocio("Você já tem dois horários marcados. Para mais, fale com a equipe.");
    }

    await tx.insert(veiculos).values({ placa: n.placa, porte: n.porte, modelo: n.modelo, cor: n.cor, clienteId: cliente.id })
      .onConflictDoNothing({ target: veiculos.placa });
    const [veiculo] = await tx.select().from(veiculos).where(eq(veiculos.placa, n.placa));
    // Só a equipe altera cadastro existente; o site público não.
    if (u) await tx.update(veiculos).set({
      porte: n.porte, modelo: n.modelo || veiculo.modelo, cor: n.cor || veiculo.cor, clienteId: cliente.id,
    }).where(eq(veiculos.id, veiculo.id));

    const [jaAberta] = await tx.select({ id: ordens.id, status: ordens.status }).from(ordens).where(and(
      eq(ordens.veiculoId, veiculo.id),
      n.tipo === "agora"
        ? inArray(ordens.status, ["aguardando", "lavando", "acabamento", "pronto"])
        : and(eq(ordens.status, "agendado"), eq(ordens.inicioPrevisto, inicio)),
    )).limit(1);
    if (jaAberta) throw new ErroNegocio(n.tipo === "agora"
      ? `Este veículo já tem a ordem nº ${jaAberta.id} em aberto.` : "Este veículo já está agendado nesse horário.");

    const [o] = await tx.insert(ordens).values({
      clienteId: cliente.id, veiculoId: veiculo.id, porte: n.porte, origem: u ? "balcao" : n.verificado ?? "site", inicioPrevisto: inicio,
      status: n.tipo === "agora" ? "aguardando" : "agendado", checkinEm: n.tipo === "agora" ? new Date(agora) : null,
      duracaoMin, subtotalCents: subtotal, totalCents: subtotal, obs: n.obs,
    }).returning();
    await tx.insert(ordemItens).values(itens.map(({ adicional: _, ...i }) => ({ ...i, ordemId: o.id })));
    if (n.tipo === "agendado") await avisar(tx, o, "confirmado", `confirmacao:${o.id}`, (b) => modelos.confirmado(b, dataHora(inicio)));
    else await avisar(tx, o, "chegada", `chegada:${o.id}`, (b) => modelos.recebido(b, fimPrevisto(o)));
    await auditar(tx, u, "ordem_criada", `OS ${o.id}`, { tipo: n.tipo, total: subtotal });
    return o;
  });
}

export async function travarOrdem(tx: Tx, id: number) {
  const [o] = await tx.select().from(ordens).where(eq(ordens.id, id)).for("update");
  if (!o) throw new ErroNegocio("Ordem não encontrada.");
  return o;
}

export async function pagoDe(tx: Tx, ordemId: number) {
  const [{ v }] = await tx.select({ v: sql<number>`coalesce(sum(${lancamentos.valorCents}), 0)::int` }).from(lancamentos)
    .where(and(eq(lancamentos.ordemId, ordemId), eq(lancamentos.tipo, "receita"), isNull(lancamentos.estornadoEm)));
  return v;
}

/** Por onde avisar o cliente: telefone do cadastro ou a conversa de número oculto ligada a ele. */
const destino = sql<string | null>`coalesce("clientes"."telefone", (select c.telefone from conversas c where c.cliente_id = "clientes"."id" order by c.ultima_em desc limit 1))`;

export const contatoDaOrdem = (tx: Tx, o: { clienteId: number; veiculoId: number }) =>
  tx.select({ nome: clientes.nome, contato: destino, placa: veiculos.placa })
    .from(clientes).innerJoin(veiculos, eq(veiculos.id, o.veiculoId)).where(eq(clientes.id, o.clienteId)).then((r) => r[0]);

type OrdemAviso = { id: number; clienteId: number; veiculoId: number; porte: Porte; token: string };

export const fimPrevisto = (o: { inicioEm: Date | null; inicioPrevisto: Date; duracaoMin: number }) =>
  horaLocal(new Date((o.inicioEm ?? o.inicioPrevisto).getTime() + o.duracaoMin * 60_000));

/** O que aconteceu com o aviso, para a equipe saber se o cliente ficou sabendo. */
export type Avisado = "fila" | "repetido" | "desligado" | "sem_contato" | "teste";

/** Aviso automático ao cliente. `chave` impede repetição se a equipe voltar e avançar a mesma etapa. */
export async function avisar(tx: Tx, o: OrdemAviso, tipo: TipoAviso, chave: string, monta: (b: modelos.Base) => modelos.Aviso): Promise<Avisado> {
  if (!avisoLigado(await lerConfig(tx), tipo)) return "desligado";
  const c = await contatoDaOrdem(tx, o);
  if (!c.contato) return "sem_contato";
  const nova = await enfileirar(tx, { contato: c.contato, ordemId: o.id, chave, ...monta({ nome: c.nome, placa: c.placa, porte: o.porte, token: o.token }) });
  return !nova ? "repetido" : liberado(c.contato) ? "fila" : "teste";
}

/** Manda ao cliente as fotos ainda não enviadas. Retorna quantas entraram na fila. */
export async function enviarFotos(tx: Tx, o: OrdemAviso, tipos: ("entrada" | "saida")[], automatico: boolean) {
  if (automatico && !avisoLigado(await lerConfig(tx), "fotos")) return 0;
  const c = await contatoDaOrdem(tx, o);
  let n = 0;
  for (const tipo of tipos) {
    const fs = await tx.select().from(fotos).where(and(eq(fotos.ordemId, o.id), eq(fotos.tipo, tipo))).orderBy(asc(fotos.id)).limit(6);
    for (const f of fs) {
      const nova = await enfileirar(tx, {
        contato: c.contato, ordemId: o.id, chave: `foto:${f.id}`, midia: f.arquivo,
        texto: tipo === "entrada" ? `${c.placa} na chegada` : `${c.placa} depois da lavagem`,
      });
      if (nova) n++;
    }
  }
  return n;
}

export async function mudarStatus(id: number, de: Status, para: Status, u: Usuario | null, motivo = "") {
  return db.transaction(async (tx) => {
    const o = await travarOrdem(tx, id);
    if (o.status !== de) throw new ErroNegocio("Outra pessoa já alterou esta ordem. Atualize a tela.");
    if (!TRANSICOES[de].includes(para)) throw new ErroNegocio(`Não é possível ir de ${de} para ${para}.`);
    if (!u && !(de === "agendado" && para === "cancelado")) throw new ErroNegocio("Ação não permitida.");
    if (u?.papel === "lavador" && ["cancelado", "faltou", "entregue"].includes(para)) throw new ErroNegocio("Só a recepção pode fazer isso.");
    if (para === "cancelado" && u && !motivo) throw new ErroNegocio("Informe o motivo do cancelamento.");

    const pago = await pagoDe(tx, id);
    if (para === "cancelado" && pago > 0) throw new ErroNegocio("Estorne os pagamentos antes de cancelar.");
    const aberto = o.totalCents - pago;
    if (para === "entregue" && aberto > 0 && u?.papel !== "dono") throw new ErroNegocio(`Faltam ${reais(aberto)}. Só o dono libera sem pagamento.`);

    const agora = new Date();
    await tx.update(ordens).set({
      status: para,
      ...(para === "aguardando" && !o.checkinEm ? { checkinEm: agora } : {}),
      ...(para === "aguardando" && de === "lavando" ? { inicioEm: null, responsavelId: null } : {}),
      ...(para === "lavando" && !o.inicioEm ? { inicioEm: agora, responsavelId: u!.id } : {}),
      ...(para === "pronto" ? { prontoEm: agora } : {}),
      ...(de === "pronto" && para === "acabamento" ? { prontoEm: null } : {}),
      ...(para === "entregue" ? { entregueEm: agora } : {}),
      ...(para === "cancelado" ? { canceladoEm: agora, canceladoMotivo: motivo || "Cancelado pelo cliente" } : {}),
    }).where(eq(ordens.id, id));

    const previsao = fimPrevisto({ ...o, inicioEm: para === "lavando" ? o.inicioEm ?? agora : o.inicioEm });
    const falta = aberto > 0 ? reais(aberto) : null;
    let avisado: Avisado | null = null;
    if (para === "aguardando" && de !== "lavando") {
      const fim = horaLocal(new Date(Math.max(agora.getTime(), o.inicioPrevisto.getTime()) + o.duracaoMin * 60_000));
      avisado = await avisar(tx, o, "chegada", `chegada:${id}`, (b) => modelos.recebido(b, fim));
    }
    if (para === "lavando" && de === "aguardando") avisado = await avisar(tx, o, "lavando", `lavando:${id}`, (b) => modelos.lavando(b, previsao));
    if (para === "acabamento" && de === "lavando") avisado = await avisar(tx, o, "acabamento", `acabamento:${id}`, (b) => modelos.acabamento(b, previsao));
    if (para === "pronto") {
      avisado = await avisar(tx, o, "pronto", `pronto:${id}`, (b) => modelos.finalizado(b, falta));
      await enviarFotos(tx, o, ["saida"], true);
    }
    if (para === "entregue") avisado = await avisar(tx, o, "entregue", `avaliacao:${id}`, modelos.avaliacao);
    if (para === "faltou") avisado = await avisar(tx, o, "faltou", `faltou:${id}`, (b) => modelos.faltou(b, dataHora(o.inicioPrevisto)));
    if (para === "cancelado" && u && de === "agendado") avisado = await avisar(tx, o, "cancelado", `cancelado:${id}`, (b) => modelos.cancelado(b, dataHora(o.inicioPrevisto)));
    if (para === "cancelado") await cancelarCobranca(tx, id);
    const desfazivel = !!u && DESFAZIVEIS.includes(para);
    // Avisos desta mudança esperam um pouco na fila: o toque errado pode ser desfeito antes de o cliente receber.
    if (desfazivel) await tx.update(mensagens).set({ proximaEm: sql`now() + make_interval(secs => ${ESPERA_AVISO_S})` })
      .where(and(eq(mensagens.ordemId, id), eq(mensagens.status, "fila"), eq(mensagens.criadoEm, sql`now()`)));
    await auditar(tx, u, "status", `OS ${id}`, {
      de, para, ...(motivo ? { motivo } : {}), ...(para === "entregue" && aberto > 0 ? { pendente: aberto } : {}),
      ...(desfazivel ? { antes: { checkinEm: o.checkinEm, inicioEm: o.inicioEm, responsavelId: o.responsavelId, prontoEm: o.prontoEm, entregueEm: o.entregueEm } } : {}),
    });
    return avisado;
  });
}

const ESPERA_AVISO_S = 15;
const PRAZO_DESFAZER_S = 60;

type Antes = Record<"checkinEm" | "inicioEm" | "prontoEm" | "entregueEm", string | null> & { responsavelId: number | null };

/**
 * Volta a última mudança de etapa feita por esta pessoa, se for recente e ninguém mexeu depois.
 * Os avisos dela que ainda estão na fila são apagados. Retorna se algum aviso já tinha saído.
 */
export async function desfazerStatus(id: number, u: Usuario) {
  return db.transaction(async (tx) => {
    const o = await travarOrdem(tx, id);
    const [a] = await tx.select().from(auditoria).where(and(
      gt(auditoria.criadoEm, sql`now() - make_interval(secs => ${PRAZO_DESFAZER_S})`), eq(auditoria.alvo, `OS ${id}`), eq(auditoria.acao, "status"),
    )).orderBy(desc(auditoria.id)).limit(1);
    const d = a?.detalhes as { de: Status; para: Status; antes?: Antes } | undefined;
    if (!a || !d?.antes || d.para !== o.status || a.usuarioId !== u.id)
      throw new ErroNegocio("Não dá mais para desfazer. Mude a etapa pela ordem de serviço.");
    const data = (v: string | null) => (v ? new Date(v) : null);
    await tx.update(ordens).set({
      status: d.de, checkinEm: data(d.antes.checkinEm), inicioEm: data(d.antes.inicioEm), responsavelId: d.antes.responsavelId,
      prontoEm: data(d.antes.prontoEm), entregueEm: data(d.antes.entregueEm),
    }).where(eq(ordens.id, id));
    const daMudanca = and(eq(mensagens.ordemId, id), eq(mensagens.criadoEm, sql`(select criado_em from auditoria where id = ${a.id})`));
    await tx.delete(mensagens).where(and(daMudanca, eq(mensagens.status, "fila")));
    const [{ n }] = await tx.select({ n: count() }).from(mensagens).where(daMudanca);
    await auditar(tx, u, "status_desfeito", `OS ${id}`, { de: d.para, para: d.de });
    return n > 0;
  });
}

/** Remonta os itens. Serviço que já estava na ordem mantém o preço combinado se o porte não mudou. */
export async function alterarItens(id: number, porte: Porte, servicoIds: number[], u: Usuario) {
  return db.transaction(async (tx) => {
    await travarAgenda(tx);
    const o = await travarOrdem(tx, id);
    if (["entregue", "cancelado"].includes(o.status)) throw new ErroNegocio("Ordem encerrada não pode ser alterada.");
    const atuais = porte === o.porte ? await tx.select().from(ordemItens).where(eq(ordemItens.ordemId, id)) : [];
    const mantidos = atuais.filter((a) => servicoIds.includes(a.servicoId));
    const novosIds = servicoIds.filter((s) => !mantidos.some((m) => m.servicoId === s));
    const novos = novosIds.length || !mantidos.length ? await itensPara(tx, porte, novosIds) : [];
    const itens = [...mantidos, ...novos].map(({ servicoId, descricao, precoCents, duracaoMin }) => ({ servicoId, descricao, precoCents, duracaoMin, ordemId: id }));
    const subtotal = itens.reduce((s, i) => s + i.precoCents, 0);
    if (o.descontoCents > subtotal) throw new ErroNegocio("O desconto ficou maior que o valor. Remova o desconto antes.");
    const total = subtotal - o.descontoCents;
    const pago = await pagoDe(tx, id);
    if (pago > total) throw new ErroNegocio(`Já foram pagos ${reais(pago)}, mais que o novo total. Estorne antes.`);
    if (u.papel !== "dono" && subtotal > 0 && o.descontoCents * 100 > subtotal * (await lerConfig(tx)).descontoMaxPct)
      throw new ErroNegocio("O desconto passaria do limite para este valor.");
    await tx.delete(ordemItens).where(eq(ordemItens.ordemId, id));
    await tx.insert(ordemItens).values(itens);
    await tx.update(ordens).set({ porte, subtotalCents: subtotal, totalCents: total, duracaoMin: itens.reduce((s, i) => s + i.duracaoMin, 0) })
      .where(eq(ordens.id, id));
    await tx.update(veiculos).set({ porte }).where(eq(veiculos.id, o.veiculoId));
    await auditar(tx, u, "itens_alterados", `OS ${id}`, { de: o.totalCents, para: total });
    if (total !== o.totalCents) await valorMudou(tx, { ...o, porte }, total);
  });
}

export async function aplicarDesconto(id: number, cents: number, motivo: string, u: Usuario) {
  return db.transaction(async (tx) => {
    const o = await travarOrdem(tx, id);
    if (["entregue", "cancelado"].includes(o.status)) throw new ErroNegocio("Ordem encerrada.");
    if (cents > o.subtotalCents) throw new ErroNegocio("Desconto maior que o valor.");
    if (cents > 0 && !motivo) throw new ErroNegocio("Informe o motivo do desconto.");
    const { descontoMaxPct } = await lerConfig(tx);
    if (u.papel !== "dono" && cents * 100 > o.subtotalCents * descontoMaxPct) throw new ErroNegocio(`Seu limite é ${descontoMaxPct}%. Peça ao dono.`);
    const total = o.subtotalCents - cents;
    if ((await pagoDe(tx, id)) > total) throw new ErroNegocio("O valor já pago é maior que o novo total.");
    await tx.update(ordens).set({ descontoCents: cents, descontoMotivo: cents ? motivo : "", totalCents: total }).where(eq(ordens.id, id));
    await auditar(tx, u, "desconto", `OS ${id}`, { de: o.descontoCents, para: cents, motivo });
    if (total !== o.totalCents) await valorMudou(tx, o, total);
  });
}

const cancelarCobranca = (tx: Tx, ordemId: number) =>
  tx.update(cobrancas).set({ status: "cancelada" }).where(and(eq(cobrancas.ordemId, ordemId), inArray(cobrancas.status, ["ativa", "criando"])));

/** Valor novo: a cobrança Pix antiga deixa de valer e o cliente é avisado. */
async function valorMudou(tx: Tx, o: OrdemAviso, total: number) {
  await cancelarCobranca(tx, o.id);
  const itens = (await tx.select().from(ordemItens).where(eq(ordemItens.ordemId, o.id)).orderBy(asc(ordemItens.id))).map((i) => i.descricao).join(" + ");
  await avisar(tx, o, "alterado", `alterado:${o.id}:${Date.now()}`, (b) => modelos.alterado(b, itens, reais(total)));
}

/** A cobrança em aberto, inclusive a que ainda está sendo preparada ("criando"). */
export const cobrancaAberta = async (tx: Tx, ordemId: number) =>
  (await tx.select().from(cobrancas).where(and(eq(cobrancas.ordemId, ordemId), inArray(cobrancas.status, ["ativa", "criando"])))).at(0);

export const cobrancaAtiva = async (tx: Tx, ordemId: number) =>
  (await tx.select().from(cobrancas).where(and(eq(cobrancas.ordemId, ordemId), eq(cobrancas.status, "ativa")))).at(0);

export async function caixaAberto(tx: Tx = db, travar = false) {
  const q = tx.select().from(caixas).where(isNull(caixas.fechadoEm));
  return (travar ? await q.for("update") : await q)[0];
}

async function exigirCaixa(tx: Tx) {
  const c = await caixaAberto(tx, true);
  if (!c) throw new ErroNegocio("Abra o caixa primeiro.");
  return c;
}

export async function receberPagamento(id: number, forma: Forma, cents: number, u: Usuario) {
  return db.transaction(async (tx) => {
    const o = await travarOrdem(tx, id);
    if (["cancelado", "faltou"].includes(o.status)) throw new ErroNegocio("Ordem cancelada.");
    const aberto = o.totalCents - (await pagoDe(tx, id));
    if (cents < 1) throw new ErroNegocio("Informe o valor.");
    if (cents > aberto) throw new ErroNegocio(aberto > 0 ? `O valor em aberto é ${reais(aberto)}.` : "Esta ordem já está paga.");
    const caixa = await exigirCaixa(tx);
    const cfg = await lerConfig(tx);
    const taxa = forma === "debito" ? cfg.taxaDebito : forma === "credito" ? cfg.taxaCredito : 0; // Pix recebido à mão não passa pelo Mercado Pago
    const [l] = await tx.insert(lancamentos).values({
      tipo: "receita", categoria: "Lavagens", descricao: `OS ${id}`, valorCents: cents, taxaCents: Math.round((cents * taxa) / 10_000),
      forma, data: dataLocal(), ordemId: id, caixaId: caixa.id, usuarioId: u.id,
    }).returning();
    // Recebido à mão: o Pix em aberto deixa de valer (e a rotina cancela no Mercado Pago, se for de lá).
    const cob = await cobrancaAtiva(tx, id);
    if (cob?.provedor === "estatico" && forma === "pix" && cob.valorCents === cents) await tx.update(cobrancas).set({ status: "paga" }).where(eq(cobrancas.id, cob.id));
    else await cancelarCobranca(tx, id);
    await avisar(tx, o, "pagamento", `pagamento:${l.id}`, () => modelos.pagamento(reais(cents), FORMAS[forma].toLowerCase(), aberto > cents ? reais(aberto - cents) : null));
    await auditar(tx, u, "pagamento", `OS ${id}`, { forma, valor: cents });
  });
}

/** `devolvido`: o dinheiro voltou fora da gaveta (Mercado Pago), então vale mesmo com o caixa já fechado. */
export async function estornar(lancId: number, motivo: string, u: Usuario, devolvido = false) {
  if (!motivo) throw new ErroNegocio("Informe o motivo do estorno.");
  return db.transaction(async (tx) => {
    const [l] = await tx.select().from(lancamentos).where(eq(lancamentos.id, lancId)).for("update");
    if (!l || l.estornadoEm) throw new ErroNegocio("Lançamento não encontrado ou já estornado.");
    if (l.caixaId && !devolvido) {
      const [c] = await tx.select().from(caixas).where(eq(caixas.id, l.caixaId)).for("update");
      if (c.fechadoEm) throw new ErroNegocio("Este caixa já foi fechado. Registre a devolução como despesa.");
    }
    await tx.update(lancamentos).set({ estornadoEm: new Date(), estornoMotivo: motivo }).where(eq(lancamentos.id, lancId));
    await auditar(tx, u, "estorno", l.ordemId ? `OS ${l.ordemId}` : `Lançamento ${l.id}`, { valor: l.valorCents, forma: l.forma, motivo });
  });
}

export const ultimoFechado = async (tx: Tx = db) =>
  (await tx.select().from(caixas).where(isNotNull(caixas.fechadoEm)).orderBy(desc(caixas.id)).limit(1)).at(0);

export async function abrirCaixa(inicialCents: number, obs: string, u: Usuario) {
  if (await caixaAberto()) throw new ErroNegocio("O caixa já está aberto.");
  const anterior = (await ultimoFechado())?.contadoCents ?? inicialCents;
  const mudou = anterior !== inicialCents;
  if (mudou && !obs) throw new ErroNegocio(`O último fechamento deixou ${reais(anterior)} na gaveta. Informe o motivo da diferença.`);
  const r = await db.insert(caixas).values({ abertoPor: u.id, inicialCents, aberturaObs: mudou ? obs : "" }).onConflictDoNothing().returning();
  if (!r.length) throw new ErroNegocio("O caixa já está aberto.");
  await auditar(db, u, "caixa_aberto", `Caixa ${r[0].id}`, { inicial: inicialCents, ...(mudou ? { anterior, motivo: obs } : {}) });
}

/** Dinheiro que deveria estar na gaveta. */
export async function esperadoEmDinheiro(tx: Tx, caixa: { id: number; inicialCents: number }) {
  const [{ v }] = await tx.select({
    v: sql<number>`coalesce(sum(case when ${lancamentos.tipo} in ('receita', 'suprimento') then ${lancamentos.valorCents} else -${lancamentos.valorCents} end), 0)::int`,
  }).from(lancamentos).where(and(eq(lancamentos.caixaId, caixa.id), eq(lancamentos.forma, "dinheiro"), isNull(lancamentos.estornadoEm)));
  return caixa.inicialCents + v;
}

/** Com diferença, só fecha com observação. A contagem recusada fica no registro: quem tenta vários valores aparece. */
export async function fecharCaixa(contadoCents: number, obs: string, u: Usuario) {
  const r = await db.transaction(async (tx) => {
    const c = await exigirCaixa(tx);
    const esperado = await esperadoEmDinheiro(tx, c);
    if (contadoCents !== esperado && !obs) {
      await auditar(tx, u, "caixa_contagem_recusada", `Caixa ${c.id}`, { esperado, contado: contadoCents });
      return { fechou: false, dif: contadoCents - esperado, esperado };
    }
    await tx.update(caixas).set({ fechadoPor: u.id, fechadoEm: new Date(), esperadoCents: esperado, contadoCents, obs }).where(eq(caixas.id, c.id));
    await auditar(tx, u, "caixa_fechado", `Caixa ${c.id}`, { esperado, contado: contadoCents, ...(obs ? { obs } : {}) });
    return { fechou: true, dif: contadoCents - esperado, esperado };
  });
  if (!r.fechou) throw new ErroNegocio(`A contagem não bate com o sistema: ${r.dif < 0 ? "faltam" : "sobram"} ${reais(Math.abs(r.dif))} (esperado ${reais(r.esperado)}). Conte de novo; se for isso mesmo, escreva o que houve na observação.`);
  return r.dif;
}

export async function movimentar(
  m: { tipo: "despesa" | "suprimento" | "sangria"; categoria: string; descricao: string; valorCents: number; forma: Forma; data: string }, u: Usuario,
) {
  if (m.valorCents < 1) throw new ErroNegocio("Informe o valor.");
  return db.transaction(async (tx) => {
    // Só dinheiro passa pela gaveta; despesa em Pix ou cartão não depende do caixa.
    const caixa = m.tipo !== "despesa" || m.forma === "dinheiro" ? await exigirCaixa(tx) : undefined;
    if (caixa && m.tipo !== "suprimento" && (await esperadoEmDinheiro(tx, caixa)) < m.valorCents) throw new ErroNegocio("Não há dinheiro suficiente no caixa.");
    const [l] = await tx.insert(lancamentos).values({ ...m, data: caixa ? dataLocal() : m.data, caixaId: caixa?.id, usuarioId: u.id }).returning();
    await auditar(tx, u, m.tipo, `Lançamento ${l.id}`, { valor: m.valorCents, categoria: m.categoria });
  });
}

export async function salvarVistoria(id: number, v: Vistoria, u: Usuario) {
  await db.transaction(async (tx) => {
    const [o] = await tx.update(ordens).set({ vistoria: v })
      .where(and(eq(ordens.id, id), inArray(ordens.status, ["aguardando", "lavando", "acabamento", "pronto"]))).returning();
    if (!o) throw new ErroNegocio("A vistoria só pode ser feita com o veículo no pátio.");
    await auditar(tx, u, "vistoria", `OS ${id}`);
    await avisar(tx, o, "vistoria", `vistoria:${id}`, (b) => modelos.vistoria(b, v.avarias));
    await enviarFotos(tx, o, ["entrada"], true);
  });
}

export async function avaliar(token: string, nota: number, texto: string) {
  const r = await db.update(ordens).set({ nota, notaTexto: texto.slice(0, 500) })
    .where(and(eq(ordens.token, token), eq(ordens.status, "entregue"), isNull(ordens.nota))).returning({ id: ordens.id });
  if (!r.length) throw new ErroNegocio("Esta avaliação já foi enviada.");
}

export async function remarcar(id: number, data: string, hora: string, u: Usuario | null) {
  return db.transaction(async (tx) => {
    await travarAgenda(tx);
    const o = await travarOrdem(tx, id);
    if (o.status !== "agendado") throw new ErroNegocio("Só é possível remarcar o que está agendado.");
    // Sai da agenda durante a conta, para poder mover para um horário vizinho.
    await tx.update(ordens).set({ status: "cancelado" }).where(eq(ordens.id, id));
    if (!(await horariosDoDia(tx, data, o.duracaoMin, { publico: !u })).includes(hora)) throw new ErroNegocio("Horário indisponível.");
    const inicio = instante(data, hora);
    await tx.update(ordens).set({ status: "agendado", inicioPrevisto: inicio, confirmadoEm: null }).where(eq(ordens.id, id));
    await avisar(tx, o, "confirmado", `confirmacao:${id}:${inicio.getTime()}`, (b) => modelos.confirmado(b, dataHora(inicio)));
    await auditar(tx, u, "remarcado", `OS ${id}`, { de: o.inicioPrevisto.toISOString(), para: inicio.toISOString() });
  });
}

export async function enfileirarLembretes(agora = new Date()) {
  const cfg = await lerConfig();
  if (!cfg.lembreteHoras || !avisoLigado(cfg, "lembrete")) return;
  const ate = new Date(agora.getTime() + cfg.lembreteHoras * 3_600_000);
  const linhas = await db.select().from(ordens).where(and(
    eq(ordens.status, "agendado"), isNull(ordens.confirmadoEm), gt(ordens.inicioPrevisto, agora), lt(ordens.inicioPrevisto, ate),
    // quem acabou de marcar não precisa de lembrete
    lt(ordens.criadoEm, new Date(agora.getTime() - 2 * 3_600_000)),
  ));
  for (const o of linhas) await avisar(db, o, "lembrete", `lembrete:${o.id}:${o.inicioPrevisto.getTime()}`, (b) => modelos.lembrete(b, dataHora(o.inicioPrevisto)));
}

/** Depois do fechamento, manda ao dono o resumo do dia (uma vez). */
export async function enfileirarResumo(agora = new Date()) {
  const cfg = await lerConfig();
  const hoje = dataLocal(agora);
  const h = cfg.horarios[diaSemana(hoje)];
  if (!cfg.telefoneDono || !h || agora < instante(hoje, h.fecha)) return;
  const [ini, fim] = limitesDia(hoje);
  const [amanhaIni, amanhaFim] = limitesDia(somaDias(hoje, 1));
  const [[e], [f], [a]] = await Promise.all([
    db.select({ n: count() }).from(ordens).where(and(gte(ordens.entregueEm, ini), lt(ordens.entregueEm, fim))),
    db.select({
      receita: sql<number>`coalesce(sum(${lancamentos.valorCents}) filter (where ${lancamentos.tipo} = 'receita'), 0)::int`,
      despesa: sql<number>`coalesce(sum(${lancamentos.valorCents}) filter (where ${lancamentos.tipo} = 'despesa'), 0)::int`,
    }).from(lancamentos).where(and(eq(lancamentos.data, hoje), isNull(lancamentos.estornadoEm))),
    db.select({ n: count() }).from(ordens).where(and(eq(ordens.status, "agendado"), gte(ordens.inicioPrevisto, amanhaIni), lt(ordens.inicioPrevisto, amanhaFim))),
  ]);
  await enfileirar(db, {
    contato: cfg.telefoneDono, chave: `resumo:${hoje}`,
    ...modelos.resumoDia([`${hoje.slice(8)}/${hoje.slice(5, 7)}`, String(e.n), reais(f.receita), reais(f.despesa), String(a.n)]),
  });
}
