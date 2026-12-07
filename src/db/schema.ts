import { sql } from "drizzle-orm";
import {
  type AnyPgColumn, boolean, date, index, integer, jsonb, pgEnum, pgTable, primaryKey, serial, text, timestamp, uniqueIndex, uuid,
} from "drizzle-orm/pg-core";

const ts = () => timestamp({ withTimezone: true });

export const papelEnum = pgEnum("papel", ["dono", "caixa", "lavador"]);
export const porteEnum = pgEnum("porte", ["moto", "hatch", "seda", "suv", "picape"]);
export const statusEnum = pgEnum("status_ordem", [
  "agendado", "aguardando", "lavando", "acabamento", "pronto", "entregue", "cancelado", "faltou",
]);
export const origemEnum = pgEnum("origem", ["balcao", "site", "whatsapp"]);
export const formaEnum = pgEnum("forma", ["dinheiro", "pix", "debito", "credito"]);
export const tipoLancEnum = pgEnum("tipo_lancamento", ["receita", "despesa", "suprimento", "sangria"]);
export const statusMsgEnum = pgEnum("status_mensagem", ["fila", "enviando", "enviada", "simulada", "erro", "expirada", "recebida"]);

export type Papel = (typeof papelEnum.enumValues)[number];
export type Porte = (typeof porteEnum.enumValues)[number];
export type Status = (typeof statusEnum.enumValues)[number];
export type Forma = (typeof formaEnum.enumValues)[number];

/** Índice 0 = domingo. null = fechado. */
export type Horarios = ({ abre: string; fecha: string } | null)[];
/** Avisos automáticos: só guarda o que o dono mudou; o padrão está em lib/avisos.ts. */
export type AvisosConfig = Record<string, boolean>;
export type Vistoria = { itens: string[]; avarias: string; feitaPor: string; feitaEm: string };

export const usuarios = pgTable("usuarios", {
  id: serial().primaryKey(),
  nome: text().notNull(),
  login: text().notNull().unique(),
  senhaHash: text().notNull(),
  papel: papelEnum().notNull(),
  ativo: boolean().notNull().default(true),
  criadoEm: ts().notNull().defaultNow(),
});

export const sessoes = pgTable("sessoes", {
  tokenHash: text().primaryKey(),
  usuarioId: integer().notNull().references(() => usuarios.id, { onDelete: "cascade" }),
  expiraEm: ts().notNull(),
});

export const config = pgTable("config", {
  id: integer().primaryKey().default(1),
  nome: text().notNull().default("Mino's Lava Jato"),
  telefone: text().notNull().default(""),
  endereco: text().notNull().default(""),
  telefoneDono: text().notNull().default(""),
  boxes: integer().notNull().default(2),
  intervaloMin: integer().notNull().default(30),
  antecedenciaMin: integer().notNull().default(60),
  diasAgenda: integer().notNull().default(14),
  lembreteHoras: integer().notNull().default(3),
  horarios: jsonb().$type<Horarios>().notNull(),
  descontoMaxPct: integer().notNull().default(10),
  /** Centésimos de por cento: 199 = 1,99% */
  taxaDebito: integer().notNull().default(0),
  taxaCredito: integer().notNull().default(0),
  taxaPix: integer().notNull().default(0),
  pixChave: text().notNull().default(""),
  pixCidade: text().notNull().default(""),
  botAtivo: boolean().notNull().default(true),
  whatsappLoja: text().notNull().default(""),
  formularioPublico: boolean().notNull().default(false),
  avisos: jsonb().$type<AvisosConfig>().notNull().default({}),
  agenteNome: text().notNull().default("Nina"),
  agenteInstrucoes: text().notNull().default(""),
});

export const bloqueios = pgTable("bloqueios", {
  data: date({ mode: "string" }).primaryKey(),
  motivo: text().notNull(),
});

export const servicos = pgTable("servicos", {
  id: serial().primaryKey(),
  nome: text().notNull(),
  descricao: text().notNull().default(""),
  adicional: boolean().notNull().default(false),
  online: boolean().notNull().default(true),
  ativo: boolean().notNull().default(true),
  ordem: integer().notNull().default(0),
});

export const servicoPrecos = pgTable("servico_precos", {
  servicoId: integer().notNull().references(() => servicos.id, { onDelete: "cascade" }),
  porte: porteEnum().notNull(),
  precoCents: integer().notNull(),
  duracaoMin: integer().notNull(),
}, (t) => [primaryKey({ columns: [t.servicoId, t.porte] })]);

export const clientes = pgTable("clientes", {
  id: serial().primaryKey(),
  nome: text().notNull(),
  /** Confirmado pelo WhatsApp ou pela equipe: é o que identifica o cliente. */
  telefone: text().unique(),
  /** Digitado por quem entrou com número oculto: serve de contato, nunca de identificação. */
  telefoneInformado: text().notNull().default(""),
  aceitaPromo: boolean().notNull().default(false),
  aceitaPromoEm: ts(),
  obs: text().notNull().default(""),
  criadoEm: ts().notNull().defaultNow(),
});

export const veiculos = pgTable("veiculos", {
  id: serial().primaryKey(),
  placa: text().notNull().unique(),
  porte: porteEnum().notNull(),
  modelo: text().notNull().default(""),
  cor: text().notNull().default(""),
  clienteId: integer().references(() => clientes.id),
});

/** Agendamento e ordem de serviço são o mesmo registro: um agendamento é uma ordem com status "agendado". */
export const ordens = pgTable("ordens", {
  id: serial().primaryKey(),
  token: uuid().notNull().unique().defaultRandom(),
  clienteId: integer().notNull().references(() => clientes.id),
  veiculoId: integer().notNull().references(() => veiculos.id),
  porte: porteEnum().notNull(),
  status: statusEnum().notNull(),
  origem: origemEnum().notNull(),
  inicioPrevisto: ts().notNull(),
  duracaoMin: integer().notNull(),
  subtotalCents: integer().notNull(),
  descontoCents: integer().notNull().default(0),
  descontoMotivo: text().notNull().default(""),
  totalCents: integer().notNull(),
  obs: text().notNull().default(""),
  responsavelId: integer().references(() => usuarios.id),
  vistoria: jsonb().$type<Vistoria>(),
  confirmadoEm: ts(),
  checkinEm: ts(),
  inicioEm: ts(),
  prontoEm: ts(),
  entregueEm: ts(),
  canceladoEm: ts(),
  canceladoMotivo: text().notNull().default(""),
  nota: integer(),
  notaTexto: text().notNull().default(""),
  criadoEm: ts().notNull().defaultNow(),
}, (t) => [index().on(t.status), index().on(t.inicioPrevisto), index().on(t.clienteId), index().on(t.entregueEm)]);

export const ordemItens = pgTable("ordem_itens", {
  id: serial().primaryKey(),
  ordemId: integer().notNull().references(() => ordens.id, { onDelete: "cascade" }),
  servicoId: integer().notNull().references(() => servicos.id),
  descricao: text().notNull(),
  precoCents: integer().notNull(),
  duracaoMin: integer().notNull(),
}, (t) => [index().on(t.ordemId)]);

export const fotos = pgTable("fotos", {
  id: serial().primaryKey(),
  ordemId: integer().notNull().references(() => ordens.id, { onDelete: "cascade" }),
  tipo: text().$type<"entrada" | "saida">().notNull(),
  arquivo: text().notNull(),
  usuarioId: integer().references(() => usuarios.id),
  criadoEm: ts().notNull().defaultNow(),
}, (t) => [index().on(t.ordemId)]);

export const caixas = pgTable("caixas", {
  id: serial().primaryKey(),
  abertoPor: integer().notNull().references(() => usuarios.id),
  abertoEm: ts().notNull().defaultNow(),
  inicialCents: integer().notNull(),
  /** Motivo de abrir com valor diferente do contado no último fechamento. */
  aberturaObs: text().notNull().default(""),
  fechadoPor: integer().references(() => usuarios.id),
  fechadoEm: ts(),
  esperadoCents: integer(),
  contadoCents: integer(),
  obs: text().notNull().default(""),
}, (t) => [uniqueIndex("um_caixa_aberto").on(sql`(1)`).where(sql`${t.fechadoEm} is null`)]);

export const lancamentos = pgTable("lancamentos", {
  id: serial().primaryKey(),
  tipo: tipoLancEnum().notNull(),
  categoria: text().notNull(),
  descricao: text().notNull().default(""),
  valorCents: integer().notNull(),
  taxaCents: integer().notNull().default(0),
  forma: formaEnum().notNull(),
  data: date({ mode: "string" }).notNull(),
  ordemId: integer().references(() => ordens.id),
  caixaId: integer().references(() => caixas.id),
  /** null = baixa automática (Pix confirmado pelo Mercado Pago). */
  usuarioId: integer().references(() => usuarios.id),
  cobrancaId: integer().unique().references((): AnyPgColumn => cobrancas.id),
  estornadoEm: ts(),
  estornoMotivo: text().notNull().default(""),
  criadoEm: ts().notNull().defaultNow(),
}, (t) => [index().on(t.data), index().on(t.ordemId), index().on(t.caixaId)]);

/**
 * `contato` (coluna telefone) identifica a conversa: o telefone, ou "wa:<id>" quando o WhatsApp oculta o número.
 */
export const mensagens = pgTable("mensagens", {
  id: serial().primaryKey(),
  contato: text("telefone").notNull(),
  ordemId: integer().references(() => ordens.id),
  direcao: text().$type<"entrada" | "saida">().notNull(),
  texto: text().notNull(),
  /** Nome do arquivo de imagem na pasta de uploads. */
  midia: text(),
  autor: text().$type<"cliente" | "sistema" | "agente" | "equipe">().notNull().default("sistema"),
  /** Modelo aprovado na Meta, usado pela API oficial fora da janela de 24h. */
  modelo: text(),
  parametros: jsonb().$type<string[]>().notNull().default([]),
  /** Evita envio repetido do mesmo aviso. */
  chave: text().unique(),
  externoId: text().unique(),
  status: statusMsgEnum().notNull(),
  tentativas: integer().notNull().default(0),
  proximaEm: ts().notNull().defaultNow(),
  erro: text().notNull().default(""),
  criadoEm: ts().notNull().defaultNow(),
  enviadaEm: ts(),
}, (t) => [index().on(t.contato, t.criadoEm), index().on(t.status, t.proximaEm)]);

export const conversas = pgTable("conversas", {
  contato: text("telefone").primaryKey(),
  /** Identificador do WhatsApp (LID ou BSUID): reconhece a pessoa quando o telefone não vem. */
  waId: text().unique(),
  /** Só para contatos sem telefone; os demais são achados pelo telefone do cadastro. */
  clienteId: integer().references(() => clientes.id),
  nome: text().notNull().default(""),
  botPausadoAte: ts(),
  aguardandoHumano: boolean().notNull().default(false),
  motivoHumano: text().notNull().default(""),
  /** Quando o agente deve responder (espera a pessoa terminar de escrever). */
  responderEm: ts(),
  tentativas: integer().notNull().default(0),
  ultimaEm: ts().notNull().defaultNow(),
}, (t) => [index().on(t.responderEm)]);

/** Links de acesso enviados pelo WhatsApp: uso único e curta validade. */
export const acessos = pgTable("acessos", {
  tokenHash: text().primaryKey(),
  contato: text().notNull(),
  expiraEm: ts().notNull(),
  usadoEm: ts(),
  criadoEm: ts().notNull().defaultNow(),
}, (t) => [index().on(t.contato)]);

export const sessoesCliente = pgTable("sessoes_cliente", {
  tokenHash: text().primaryKey(),
  contato: text().notNull(),
  expiraEm: ts().notNull(),
}, (t) => [index().on(t.contato)]);

/** criando: pedido em andamento no Mercado Pago. devolvida/contestada: dinheiro voltou ou está em disputa. */
export type StatusCobranca = "criando" | "ativa" | "paga" | "cancelada" | "expirada" | "falhou" | "devolvida" | "contestada";

export const cobrancas = pgTable("cobrancas", {
  id: serial().primaryKey(),
  ordemId: integer().notNull().references(() => ordens.id, { onDelete: "cascade" }),
  provedor: text().$type<"estatico" | "mercadopago">().notNull().default("estatico"),
  txid: text().notNull().unique(),
  valorCents: integer().notNull(),
  codigo: text().notNull(),
  status: text().$type<StatusCobranca>().notNull().default("ativa"),
  origem: text().$type<"painel" | "cliente" | "agente">().notNull(),
  mpOrderId: text().unique(),
  ticketUrl: text().notNull().default(""),
  /** O código ainda não saiu: mandar ao cliente assim que o Mercado Pago liberar. */
  enviarQuandoPronto: boolean().notNull().default(false),
  expiraEm: ts(),
  /** Já chegou a um estado final no Mercado Pago: não precisa mais consultar nem cancelar lá. */
  mpEncerrada: boolean().notNull().default(false),
  criadoEm: ts().notNull().defaultNow(),
}, (t) => [
  index().on(t.ordemId), index().on(t.provedor, t.mpEncerrada),
  uniqueIndex("uma_cobranca_ativa").on(t.ordemId).where(sql`${t.status} in ('ativa', 'criando')`),
]);

/**
 * Base de conhecimento do agente: perguntas e respostas escritas pela loja.
 * Resposta vazia = dúvida de cliente que o agente não achou aqui, esperando a loja responder.
 */
export const conhecimento = pgTable("conhecimento", {
  id: serial().primaryKey(),
  pergunta: text().notNull(),
  resposta: text().notNull().default(""),
  /** Quantas vezes clientes perguntaram isso sem achar resposta. */
  vezes: integer().notNull().default(0),
  criadoEm: ts().notNull().defaultNow(),
  atualizadoEm: ts().notNull().defaultNow(),
});

export const auditoria = pgTable("auditoria", {
  id: serial().primaryKey(),
  usuarioId: integer().references(() => usuarios.id),
  acao: text().notNull(),
  alvo: text().notNull().default(""),
  detalhes: jsonb().$type<Record<string, unknown>>().notNull().default({}),
  criadoEm: ts().notNull().defaultNow(),
}, (t) => [index().on(t.criadoEm)]);
