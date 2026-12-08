import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { and, count, eq, gt, isNotNull, sql } from "drizzle-orm";
import { z } from "zod";
import { db, fotos, mensagens, ordens, porteEnum, type Porte } from "@/db";
import { adicionarVeiculo, atendimentosDo, ordemDoCliente, veiculosDo } from "../atendimentos";
import { gerarCobranca, verificarPagamento } from "../cobrancas";
import { anotarDuvida, buscarConhecimento } from "../conhecimento";
import { clienteDoContato, criarAcesso, LINK_MIN } from "../contatos";
import { permitido } from "../limite";
import * as R from "../ordens";
import { servicosOpcoes } from "../servicos";
import { dataCurta, dataHora, dataLocal, ehData, somaDias } from "../tempo";
import { DIAS, duracao, ErroNegocio, placaBR, PORTES, reais, STATUS } from "../util";
import { passarParaEquipe, pedirAjudaDaEquipe } from "../whatsapp/entrada";
import { enfileirar } from "../whatsapp/fila";

/**
 * Servidor MCP de uma única conversa. O contato é fixado aqui, fora do alcance do modelo: nenhuma
 * ferramenta recebe telefone, cliente ou SQL, então não há pedido que leve a dados de outra pessoa.
 */
export function criarServidorMcp(contato: string, sinais: { passou: boolean }) {
  const s = new McpServer({ name: "lavajato", version: "1.0.0" });

  const ferramenta = <T extends z.ZodRawShape>(nome: string, descricao: string, entrada: T, fn: (a: z.output<z.ZodObject<T>>) => Promise<unknown>) =>
    s.registerTool(nome, { description: descricao, inputSchema: entrada }, (async (a: z.output<z.ZodObject<T>>) => {
      try {
        const r = await fn(a);
        return { content: [{ type: "text" as const, text: typeof r === "string" ? r : JSON.stringify(r) }] };
      } catch (e) {
        if (!(e instanceof ErroNegocio)) console.error(`[agente] ${nome}:`, e);
        return { isError: true, content: [{ type: "text" as const, text: e instanceof ErroNegocio ? e.message : "Falha interna. Chame a equipe." }] };
      }
    }) as never);

  const cliente = async () => {
    const c = await clienteDoContato(db, contato);
    if (!c) throw new ErroNegocio("Esta pessoa ainda não tem cadastro. Use enviar_link_acesso para ela se cadastrar.");
    return c;
  };
  const minhaOrdem = async (id: number) => {
    const o = await ordemDoCliente(db, (await cliente()).id, id);
    if (!o) throw new ErroNegocio("Atendimento não encontrado para esta pessoa.");
    return o;
  };
  const ordemId = z.number().int().positive().max(2147483647).describe("Número do atendimento (OS), obtido em meus_atendimentos");
  const porte = z.enum(porteEnum.enumValues).describe("Porte do veículo");

  ferramenta("meu_cadastro", "Nome e veículos da pessoa desta conversa. Use para saber se ela já tem cadastro e qual é o carro ou a moto dela.", {}, async () => {
    const c = await clienteDoContato(db, contato);
    if (!c) return { cadastrado: false };
    return { cadastrado: true, nome: c.nome, veiculos: (await veiculosDo(db, c.id)).map(({ id: _, ...v }) => v) };
  });

  ferramenta("meus_atendimentos", "Situação atual dos veículos da pessoa na loja (etapa, previsão, valor em aberto), agendamentos futuros e últimos atendimentos. Consulte sempre que perguntarem do carro ou da moto: a situação muda a cada minuto.", {}, async () => {
    const c = await cliente();
    const [abertos, historico] = await Promise.all([atendimentosDo(db, c.id, "abertos"), atendimentosDo(db, c.id, "historico", 5)]);
    const nFotos = await db.select({ id: fotos.ordemId, n: count() }).from(fotos).innerJoin(ordens, eq(ordens.id, fotos.ordemId)).where(eq(ordens.clienteId, c.id)).groupBy(fotos.ordemId);
    const ver = ({ o, placa, modelo, itens, pago }: (typeof abertos)[number]) => ({
      ordemId: o.id, placa, modelo, servicos: itens, situacao: STATUS[o.status], marcadoPara: dataHora(o.inicioPrevisto),
      ...(["aguardando", "lavando", "acabamento"].includes(o.status) ? { previsaoTermino: R.fimPrevisto(o) } : {}),
      ...(o.confirmadoEm ? { presencaConfirmada: true } : {}),
      total: reais(o.totalCents), emAberto: reais(Math.max(0, o.totalCents - pago)),
      ...(o.vistoria ? { avariasNaEntrada: o.vistoria.avarias || "nenhuma anotada" } : {}),
      fotos: nFotos.find((f) => f.id === o.id)?.n ?? 0,
    });
    return { agora: abertos.map(ver), ultimos: historico.map(ver) };
  });

  ferramenta("servicos_e_precos", "Tabela oficial de serviços, preços e duração. Nunca informe preço sem consultar.", { porte: porte.optional() }, async (a) =>
    (await servicosOpcoes(true)).map((x) => ({
      servicoId: x.id, nome: x.nome, descricao: x.descricao, tipo: x.adicional ? "adicional" : "principal",
      precos: Object.entries(x.precos).filter(([p]) => !a.porte || p === a.porte).map(([p, v]) => ({ porte: PORTES[p as Porte], preco: reais(v!.precoCents), duracao: duracao(v!.duracaoMin) })),
    })).filter((x) => x.precos.length));

  ferramenta("loja", "Endereço, telefone, horário de funcionamento e formas de pagamento.", {}, async () => {
    const c = await R.lerConfig();
    return {
      nome: c.nome, endereco: c.endereco || "não cadastrado", telefone: c.telefone || "não cadastrado", hoje: dataCurta(dataLocal()),
      funcionamento: c.horarios.map((h, i) => `${DIAS[i]}: ${h ? `${h.abre} às ${h.fecha}` : "fechado"}`),
      pagamento: "Pix, dinheiro, débito e crédito", semHoraMarcada: "também atendemos por ordem de chegada",
    };
  });

  ferramenta("horarios_livres", "Horários disponíveis. Sem data, procura os próximos dias.", {
    porte, servicoIds: z.array(z.number().int().positive()).min(1).max(10), data: z.string().optional().describe("AAAA-MM-DD"),
  }, async (a) => {
    if (a.data !== undefined && !ehData(a.data)) throw new ErroNegocio("Data inválida. Use AAAA-MM-DD.");
    const min = (await R.itensPara(db, a.porte, a.servicoIds, true)).reduce((t, i) => t + i.duracaoMin, 0);
    const dias = a.data ? [a.data] : Array.from({ length: 5 }, (_, i) => somaDias(dataLocal(), i));
    const r = [];
    for (const d of dias) {
      const horas = await R.horariosDoDia(db, d, min, { publico: true });
      if (horas.length || a.data) r.push({ data: d, dia: dataCurta(d), horarios: horas });
    }
    return r;
  });

  ferramenta("agendar", "Marca um horário. Só use depois que a pessoa concordar com serviço, veículo, dia e hora. A confirmação com link é enviada automaticamente em seguida.", {
    placa: z.string(), porte: porte.optional().describe("Obrigatório se a placa for nova"), servicoIds: z.array(z.number().int().positive()).min(1).max(10),
    data: z.string().describe("AAAA-MM-DD"), hora: z.string().regex(/^\d{2}:\d{2}$/), obs: z.string().max(300).optional(),
  }, async (a) => {
    const c = await cliente();
    const placa = placaBR(a.placa);
    if (!placa) throw new ErroNegocio("Placa inválida.");
    if (!ehData(a.data)) throw new ErroNegocio("Data inválida. Use AAAA-MM-DD.");
    let v = (await veiculosDo(db, c.id)).find((x) => x.placa === placa);
    if (!v) {
      if (!a.porte) throw new ErroNegocio("Veículo novo: pergunte o porte (moto, hatch, sedã, SUV ou picape).");
      if (!permitido(`placa:${contato}`, 5, 24 * 3_600_000)) throw new ErroNegocio("Muitos veículos novos hoje. Chame a equipe.");
      await adicionarVeiculo(db, c.id, { placa, porte: a.porte, modelo: "", cor: "" });
      v = { id: 0, placa, porte: a.porte, modelo: "", cor: "" };
    }
    const o = await R.criarOrdem({
      tipo: "agendado", nome: c.nome, telefone: c.telefone, clienteId: c.id, verificado: "whatsapp", placa, porte: v.porte, modelo: "", cor: "",
      servicoIds: a.servicoIds, obs: a.obs ?? "", data: a.data, hora: a.hora,
    }, null);
    return { ok: true, ordemId: o.id, quando: dataHora(o.inicioPrevisto), total: reais(o.totalCents) };
  });

  ferramenta("remarcar", "Muda o horário de um agendamento da pessoa, depois que ela escolher o novo.", {
    ordemId, data: z.string().describe("AAAA-MM-DD"), hora: z.string().regex(/^\d{2}:\d{2}$/),
  }, async (a) => {
    const o = await minhaOrdem(a.ordemId);
    if (!ehData(a.data)) throw new ErroNegocio("Data inválida. Use AAAA-MM-DD.");
    await R.remarcar(o.id, a.data, a.hora, null);
    return { ok: true };
  });

  ferramenta("cancelar_agendamento", "Cancela um agendamento da pessoa. Confirme a intenção antes.", { ordemId }, async (a) => {
    const o = await minhaOrdem(a.ordemId);
    if (o.status !== "agendado") throw new ErroNegocio("O veículo já está na loja; para cancelar agora, só com a equipe.");
    await R.mudarStatus(o.id, "agendado", "cancelado", null);
    return { ok: true };
  });

  ferramenta("confirmar_presenca", "Registra que a pessoa confirmou que vem no horário marcado.", { ordemId }, async (a) => {
    const o = await minhaOrdem(a.ordemId);
    if (o.status !== "agendado") throw new ErroNegocio("Não há agendamento pendente com esse número.");
    await db.update(ordens).set({ confirmadoEm: new Date() }).where(eq(ordens.id, o.id));
    return { ok: true, quando: dataHora(o.inicioPrevisto) };
  });

  ferramenta("enviar_pix", "Gera o Pix do valor em aberto e envia o código copia e cola em mensagem separada. Não repita o código na sua resposta.", { ordemId }, async (a) => {
    const o = await minhaOrdem(a.ordemId);
    if (!permitido(`pix:${o.id}`, 4, 3_600_000)) throw new ErroNegocio("O código já foi enviado agora há pouco nesta conversa.");
    const c = await gerarCobranca(o.id, "agente", null, true);
    if (c.status === "criando") return { ok: true, valor: reais(c.valorCents), situacao: "O Mercado Pago está demorando para soltar o código. Ele será enviado sozinho nesta conversa assim que sair. Avise a pessoa; não precisa chamar a equipe nem tentar de novo." };
    return { ok: true, valor: reais(c.valorCents), situacao: "código enviado" };
  });

  ferramenta("verificar_pagamento", "Confere agora se o Pix da pessoa já foi pago. Use quando ela disser que pagou.", { ordemId }, async (a) => {
    const o = await minhaOrdem(a.ordemId);
    const automatica = (await R.cobrancaAtiva(db, o.id))?.provedor === "mercadopago";
    if (await verificarPagamento(o.id)) return { pago: true };
    return automatica
      ? { pago: false, orientacao: "Ainda não caiu. Costuma levar poucos instantes; se ela já pagou faz tempo, chame a equipe." }
      : { pago: false, orientacao: "A conferência é feita pela equipe: use chamar_equipe." };
  });

  ferramenta("enviar_fotos", "Envia nesta conversa as fotos do veículo, da entrada e da saída, que ainda não foram mandadas.", { ordemId }, async (a) => {
    const o = await minhaOrdem(a.ordemId);
    const n = await R.enviarFotos(db, o, ["entrada", "saida"], false);
    if (n) return { enviadas: n };
    const [{ ja }] = await db.select({ ja: count() }).from(mensagens).where(and(eq(mensagens.ordemId, o.id), isNotNull(mensagens.midia)));
    return ja ? "As fotos já foram enviadas antes nesta conversa." : "Ainda não há fotos deste atendimento.";
  });

  ferramenta("enviar_link_acesso", `Envia à pessoa, em mensagem separada, o link pessoal para entrar no sistema (cadastro, agendar, acompanhar, pagar). Vale ${LINK_MIN} minutos. Não escreva o link na sua resposta.`, {}, async () => {
    if (!permitido(`link:${contato}`, 5, 3_600_000)) throw new ErroNegocio("Já foram enviados vários links há pouco. Peça para usar o último.");
    const [recente] = await db.select({ id: mensagens.id }).from(mensagens)
      .where(and(eq(mensagens.contato, contato), eq(mensagens.direcao, "saida"), gt(mensagens.criadoEm, new Date(Date.now() - 60_000)), sql`${mensagens.texto} like '%/a/%'`)).limit(1);
    if (recente) return "O link acabou de ser enviado.";
    await enfileirar(db, { contato, autor: "agente", texto: `Seu acesso (vale ${LINK_MIN} minutos): ${await criarAcesso(db, contato)}` });
    return { ok: true };
  });

  // Uma dúvida por resposta: buscar de novo com outras palavras não vira outra pendência na base.
  let duvidaAnotada = false;
  const semResposta = async (pergunta: string) => {
    if (!duvidaAnotada) {
      duvidaAnotada = true;
      await anotarDuvida(pergunta);
      await pedirAjudaDaEquipe(contato, `Dúvida: ${pergunta}`);
    }
    return "A equipe foi avisada e vai responder a dúvida por aqui; ela também ficou anotada para a loja incluir na base. Não responda por conta própria: diga numa frase que vai confirmar com a equipe e siga ajudando no resto (agendar, preços). Não use chamar_equipe por isso.";
  };

  ferramenta("perguntas_frequentes", "Base de conhecimento escrita pela loja: o que a loja faz ou não faz, comodidades, regras e políticas (chuva, atraso, cancelamento, garantia), cuidados com o veículo e outras dúvidas que as demais ferramentas não cobrem. Traz as respostas mais parecidas; use só a que de fato responder à pergunta. Se nada vier, a equipe é avisada sozinha.", {
    pergunta: z.string().min(2).max(300).describe("A dúvida do cliente numa frase curta, do jeito que ele perguntou"),
  }, async (a) => {
    const r = await buscarConhecimento(a.pergunta);
    if (r.length) return { respostas: r.map(({ pergunta, resposta }) => ({ pergunta, resposta })), seNenhumaServir: "use duvida_sem_resposta" };
    return `Nada na base sobre isso. ${await semResposta(a.pergunta)}`;
  });

  ferramenta("duvida_sem_resposta", "Quando perguntas_frequentes trouxe respostas mas nenhuma responde de fato à dúvida: avisa a equipe e anota a dúvida para a loja, sem tirar você da conversa.", {
    pergunta: z.string().min(2).max(300).describe("A dúvida do cliente numa frase curta, do jeito que ele perguntou"),
  }, async (a) => semResposta(a.pergunta));

  ferramenta("chamar_equipe", "Passa a conversa para uma pessoa da equipe e você para de responder: reclamação, dano, negociação de preço, pedido fora do comum, pagamento que a pessoa diz ter feito, ou quando ela pedir um humano. Dúvida sobre a loja não é motivo: para isso há perguntas_frequentes e duvida_sem_resposta.", {
    motivo: z.string().max(200).describe("Resumo curto para a equipe"),
  }, async (a) => {
    await passarParaEquipe(contato, a.motivo);
    sinais.passou = true;
    return { ok: true, aviso: "A equipe foi avisada e assume esta conversa. Diga isso à pessoa numa frase." };
  });

  return s;
}
