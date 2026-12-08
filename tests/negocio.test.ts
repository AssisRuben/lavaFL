import { createHmac } from "node:crypto";
import { createServer } from "node:http";
import { desc, eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import { acessos, auditoria, clientes, cobrancas, config, conversas, db, fecharBanco, fotos, lancamentos, mensagens, ordens, servicos, sessoesCliente, usuarios, veiculos } from "@/db";
import { inicializarBanco } from "@/db/inicializar";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { atenderProxima, limparResposta } from "@/lib/agente";
import { criarServidorMcp } from "@/lib/agente/mcp";
import * as K from "@/lib/conhecimento";
import { cadastrarPeloWhatsapp, adicionarVeiculo, ordemDoCliente } from "@/lib/atendimentos";
import { salvarJpeg } from "@/lib/arquivos";
import type { Usuario } from "@/lib/auth";
import { ajustarEspera, aoNotificar, estornarComDevolucao, gerarCobranca, reconciliar, verificarPagamento } from "@/lib/cobrancas";
import { assinaturaValida } from "@/lib/mercadopago";
import { clienteDoContato, contatoDaSessao, criarAcesso, encerrarSessoes, lerAcesso, mascararLink, resolverContato, usarAcesso } from "@/lib/contatos";
import * as R from "@/lib/ordens";
import { dataLocal, diaSemana, instante, somaDias } from "@/lib/tempo";
import { lerEvolution, lerOficial, receber } from "@/lib/whatsapp/entrada";
import { enfileirar, processarFila } from "@/lib/whatsapp/fila";
import { liberado } from "@/lib/whatsapp/provedores";

let dono: Usuario, caixa: Usuario, lavador: Usuario, simples: number, completa: number, cera: number;
const TEL = "5511987654321";

// Um dia útil futuro, dentro da agenda
let dia = somaDias(dataLocal(), 2);
while ([0, 6].includes(diaSemana(dia))) dia = somaDias(dia, 1);

const pedido = (extra: Partial<R.NovaOrdem> = {}): R.NovaOrdem => ({
  nome: "Maria Silva", telefone: TEL, placa: "ABC1D23", porte: "hatch", modelo: "", cor: "", servicoIds: [simples], obs: "",
  tipo: "agendado", data: dia, hora: "09:00", ...extra,
} as R.NovaOrdem);
const agora = (extra: Partial<R.NovaOrdem> = {}) => pedido({ tipo: "agora", ...extra } as Partial<R.NovaOrdem>);

beforeAll(async () => {
  await inicializarBanco();
  await inicializarBanco(); // reexecutar não duplica
  const us = await db.insert(usuarios).values([
    { nome: "Dono", login: "dono", senhaHash: "x:y", papel: "dono" },
    { nome: "Caixa", login: "caixa", senhaHash: "x:y", papel: "caixa" },
    { nome: "Lav", login: "lav", senhaHash: "x:y", papel: "lavador" },
  ]).returning();
  [dono, caixa, lavador] = us;
  const ss = await db.select().from(servicos).orderBy(servicos.ordem);
  expect(ss).toHaveLength(6);
  [simples, completa] = [ss[0].id, ss[1].id];
  cera = ss[3].id;
});
beforeEach(async () => {
  await db.execute(sql`truncate conhecimento, cobrancas, acessos, sessoes_cliente, lancamentos, caixas, mensagens, conversas, fotos, ordem_itens, ordens, veiculos, clientes, auditoria restart identity cascade`);
  await db.update(config).set({ boxes: 2, botAtivo: true, descontoMaxPct: 10, taxaCredito: 0, taxaPix: 0, telefoneDono: "", pixChave: "", avisos: {} });
});
afterAll(fecharBanco);

/** Faz o agente responder agora, sem a espera de quem ainda está digitando. */
async function agenteAgora() {
  await db.update(conversas).set({ responderEm: new Date(0) }).where(sql`responder_em is not null`);
  await atenderProxima();
}
const ultimas = () => db.select().from(mensagens).orderBy(desc(mensagens.id));

test("disputa simultânea pela mesma vaga não estoura os boxes", async () => {
  const r = await Promise.allSettled([1, 2, 3, 4, 5].map((i) =>
    R.criarOrdem(pedido({ telefone: `551198765432${i}`, placa: `ABC1D2${i}` }), null)));
  expect(r.filter((x) => x.status === "fulfilled")).toHaveLength(2);
  expect(await R.horariosDoDia(db, dia, 40, { publico: true })).not.toContain("09:00");
});

test("site: não altera cadastro existente, limita agendamentos e recusa horário inválido", async () => {
  await R.criarOrdem(pedido(), null);
  await R.criarOrdem(pedido({ nome: "Outro Nome", porte: "suv", hora: "11:00" } as any), null);
  const [c] = await db.select().from(clientes);
  const [v] = await db.select().from(veiculos);
  expect([c.nome, v.porte]).toEqual(["Maria Silva", "hatch"]);
  await expect(R.criarOrdem(pedido({ hora: "14:00", placa: "XYZ1A23" } as any), null)).rejects.toThrow("dois horários");
  await expect(R.criarOrdem(pedido({ telefone: "5511911112222", hora: "09:07" } as any), null)).rejects.toThrow();
  await expect(R.criarOrdem(pedido({ telefone: "5511911112222", data: "2020-01-01" } as any), null)).rejects.toThrow();
  await expect(R.criarOrdem(pedido({ telefone: "5511911112222", data: somaDias(dataLocal(), 60) } as any), null)).rejects.toThrow();
  await expect(R.criarOrdem(pedido({ telefone: "5511911112222", servicoIds: [cera] }), null)).rejects.toThrow("serviço principal");
  // falha não deixa cliente órfão
  expect(await db.select().from(clientes)).toHaveLength(1);
});

test("chegada sem hora entra na próxima vaga e carro repetido é recusado", async () => {
  await db.update(config).set({ boxes: 1 });
  const t = Date.now();
  const a = await R.criarOrdem(agora(), caixa, t);
  const b = await R.criarOrdem(agora({ placa: "XYZ1A23", telefone: null, nome: "Zé" }), caixa, t);
  expect(a.inicioPrevisto.getTime()).toBe(t);
  expect(b.inicioPrevisto.getTime()).toBe(t + 40 * 60_000);
  await expect(R.criarOrdem(agora(), caixa)).rejects.toThrow("já tem a ordem");
});

test("fluxo completo: pátio, pagamento, entrega, avisos e caixa", async () => {
  await db.update(config).set({ taxaCredito: 350 });
  const o = await R.criarOrdem(agora({ servicoIds: [simples, cera] }), caixa);
  expect(o.totalCents).toBe(7000);
  await expect(R.receberPagamento(o.id, "pix", 7000, caixa)).rejects.toThrow("Abra o caixa");
  await R.abrirCaixa(10000, "", caixa);
  await expect(R.abrirCaixa(0, "", caixa)).rejects.toThrow("já está aberto");

  await R.mudarStatus(o.id, "aguardando", "lavando", lavador);
  await expect(R.mudarStatus(o.id, "aguardando", "lavando", lavador)).rejects.toThrow("já alterou");
  await R.mudarStatus(o.id, "lavando", "pronto", lavador);
  await expect(R.mudarStatus(o.id, "pronto", "entregue", lavador)).rejects.toThrow("recepção");
  await expect(R.mudarStatus(o.id, "pronto", "entregue", caixa)).rejects.toThrow("Faltam R$ 70,00");

  await expect(R.aplicarDesconto(o.id, 701, "amigo", caixa)).rejects.toThrow("limite");
  await R.aplicarDesconto(o.id, 700, "amigo", caixa);
  await R.receberPagamento(o.id, "dinheiro", 3300, caixa);
  await R.receberPagamento(o.id, "credito", 3000, caixa);
  await expect(R.receberPagamento(o.id, "pix", 1, caixa)).rejects.toThrow("já está paga");
  expect((await db.select().from(lancamentos).where(eq(lancamentos.forma, "credito")))[0].taxaCents).toBe(105);
  await expect(R.alterarItens(o.id, "hatch", [simples], caixa)).rejects.toThrow();
  await R.mudarStatus(o.id, "pronto", "entregue", caixa);

  await R.movimentar({ tipo: "sangria", categoria: "Sangria", descricao: "", valorCents: 5000, forma: "dinheiro", data: "" }, caixa);
  await R.movimentar({ tipo: "despesa", categoria: "Produtos", descricao: "", valorCents: 1000, forma: "pix", data: dataLocal() }, caixa);
  await expect(R.movimentar({ tipo: "sangria", categoria: "Sangria", descricao: "", valorCents: 99999, forma: "dinheiro", data: "" }, caixa)).rejects.toThrow("suficiente");
  // 100 + 33 - 50 = 83; contou 80
  await expect(R.fecharCaixa(8000, "", caixa)).rejects.toThrow(/não bate com o sistema: faltam R\$\s3,00/); // diferença exige explicação e diz quanto
  expect(await R.caixaAberto()).toBeTruthy();
  expect((await db.select().from(auditoria)).filter((a) => a.acao === "caixa_contagem_recusada")).toHaveLength(1);
  expect(await R.fecharCaixa(8000, "troco errado", caixa)).toBe(-300);
  const [l] = await db.select().from(lancamentos).limit(1);
  await expect(R.estornar(l.id, "erro", dono)).rejects.toThrow("fechado");
  const [pelaConta] = (await db.select().from(lancamentos)).filter((x) => x.tipo === "despesa");
  await R.estornar(pelaConta.id, "lançada errada", dono); // despesa em Pix não é da gaveta: corrige mesmo com o caixa fechado

  await expect(R.abrirCaixa(5000, "", caixa)).rejects.toThrow("80,00");
  await R.abrirCaixa(5000, "levei 30 para o banco", caixa);
  expect((await R.caixaAberto())!.aberturaObs).toBe("levei 30 para o banco");
  expect(await R.fecharCaixa(5000, "", caixa)).toBe(0);
  await R.abrirCaixa(5000, "", caixa); // mesmo valor: não pede motivo
  expect(await R.fecharCaixa(5000, "", caixa)).toBe(0);

  await R.avaliar(o.token, 5, "top");
  await expect(R.avaliar(o.token, 1, "")).rejects.toThrow("já foi enviada");
  // cada ação da equipe virou um aviso, na ordem
  expect((await ultimas()).reverse().map((m) => m.modelo)).toEqual([
    "veiculo_recebido", "lavagem_iniciada", "carro_finalizado", "servicos_alterados", "pagamento_recebido", "pagamento_recebido", "avaliacao",
  ]);
  const t = (await ultimas()).reverse().map((m) => m.texto);
  expect(t[2]).toContain("Finalizado, Maria! Já pode vir buscar seu carro ABC1D23. Falta pagar R$ 70,00.");
  expect(t[4]).toContain("Recebemos R$ 33,00 no dinheiro. Ainda falta R$ 30,00.");
  expect(t[5]).toContain("Está quitado.");
});

test("toque errado no pátio: o aviso espera na fila e a mudança pode ser desfeita", async () => {
  const o = await R.criarOrdem(agora(), caixa);
  expect(await R.mudarStatus(o.id, "aguardando", "lavando", lavador)).toBe("fila"); // a equipe fica sabendo que o cliente foi avisado
  expect((await ultimas())[0].texto).toMatch(/^Maria, começamos a lavagem de seu carro ABC1D23\. Previsão de término: \d\d:\d\d\. Acompanhe: http/);
  const [lavando] = await db.select().from(ordens).where(eq(ordens.id, o.id));
  await R.mudarStatus(o.id, "lavando", "pronto", lavador);
  const [aviso] = await ultimas();
  expect(aviso.chave).toBe(`pronto:${o.id}`);
  expect(aviso.proximaEm.getTime()).toBeGreaterThan(Date.now() + 10_000); // o cliente ainda não recebeu
  await processarFila();
  expect((await ultimas())[0].status).toBe("fila");

  await expect(R.desfazerStatus(o.id, caixa)).rejects.toThrow("Não dá mais"); // só quem tocou desfaz
  expect(await R.desfazerStatus(o.id, lavador)).toBe(false);
  const [volta] = await db.select().from(ordens).where(eq(ordens.id, o.id));
  expect([volta.status, volta.prontoEm, volta.inicioEm?.getTime(), volta.responsavelId]).toEqual(["lavando", null, lavando.inicioEm!.getTime(), lavador.id]);
  expect((await ultimas()).some((m) => m.chave === `pronto:${o.id}`)).toBe(false);
  await expect(R.desfazerStatus(o.id, lavador)).rejects.toThrow("Não dá mais"); // uma vez só

  await R.mudarStatus(o.id, "lavando", "pronto", lavador); // o aviso volta para a fila
  expect((await ultimas())[0].chave).toBe(`pronto:${o.id}`);
  await db.update(mensagens).set({ status: "simulada" }).where(eq(mensagens.chave, `pronto:${o.id}`));
  expect(await R.desfazerStatus(o.id, lavador)).toBe(true); // já tinha saído: desfaz, mas avisa
  await db.update(auditoria).set({ criadoEm: new Date(Date.now() - 120_000) });
  await R.mudarStatus(o.id, "lavando", "acabamento", lavador);
  await db.update(auditoria).set({ criadoEm: new Date(Date.now() - 120_000) });
  await expect(R.desfazerStatus(o.id, lavador)).rejects.toThrow("Não dá mais"); // passou do prazo
});

test("a equipe sabe quando o cliente não recebe o aviso", async () => {
  const o = await R.criarOrdem(agora(), caixa);
  await R.mudarStatus(o.id, "aguardando", "lavando", lavador);
  await R.mudarStatus(o.id, "lavando", "pronto", lavador);
  await R.mudarStatus(o.id, "pronto", "acabamento", lavador);
  expect(await R.mudarStatus(o.id, "acabamento", "pronto", lavador)).toBe("repetido"); // não manda "pronto" duas vezes

  const semTel = await R.criarOrdem(agora({ placa: "XYZ1A23", telefone: null, nome: "Zé" }), caixa);
  expect(await R.mudarStatus(semTel.id, "aguardando", "lavando", lavador)).toBe("sem_contato");
  expect(await R.mudarStatus(semTel.id, "lavando", "aguardando", lavador)).toBeNull(); // voltar para a fila não avisa ninguém
});

test("modo de teste do WhatsApp: só o número liberado recebe e é atendido", async () => {
  process.env.WHATSAPP_TESTE = "+55 85 8880-2116"; // sem o 9, como o WhatsApp às vezes mostra
  const teste = "5585988802116";
  try {
    await enfileirar(db, { contato: TEL, texto: "para um cliente" });
    await enfileirar(db, { contato: teste, texto: "para o teste" });
    await processarFila();
    const ms = await ultimas();
    expect(ms.find((m) => m.contato === TEL)).toMatchObject({ status: "simulada", erro: expect.stringContaining("Modo de teste") });
    expect(ms.find((m) => m.contato === teste)).toMatchObject({ status: "simulada", erro: "" }); // passou pelo provedor

    await receber({ id: "t1", telefone: TEL, waId: null, nome: "Outro", texto: "oi", minha: false });
    await receber({ id: "t2", telefone: teste, waId: null, nome: "Teste", texto: "oi", minha: false });
    await receber({ id: "t3", telefone: null, waId: "BR.7", nome: "Oculto", texto: "oi", minha: false });
    expect((await ultimas()).filter((m) => m.direcao === "entrada").map((m) => m.contato)).toEqual([teste]);

    const o = await R.criarOrdem(agora(), caixa);
    expect(await R.mudarStatus(o.id, "aguardando", "lavando", lavador)).toBe("teste"); // o recado não promete aviso

    process.env.WHATSAPP_TESTE = " , "; // preenchido sem número válido: ninguém recebe
    expect(liberado(teste)).toBe(false);
  } finally {
    delete process.env.WHATSAPP_TESTE;
  }
  expect(liberado(TEL)).toBe(true);
});

test("base de conhecimento: busca sem acento e dúvida sem resposta vai para a loja", async () => {
  await K.salvarConhecimento({ pergunta: "Vocês lavam motor?", resposta: "Lavamos sim, com cuidado nas partes elétricas." });
  await K.salvarConhecimento({ pergunta: "Posso esperar na loja?", resposta: "Pode, temos sala de espera com café e wi-fi." });
  await K.salvarConhecimento({ pergunta: "E se chover depois da lavagem?", resposta: "Se chover em até 24 horas, lavamos de novo sem custo." });
  expect((await K.buscarConhecimento("oi, voces fazem lavagem de MOTOR?"))[0].pergunta).toBe("Vocês lavam motor?");
  expect((await K.buscarConhecimento("tem lugar pra esperar?"))[0].pergunta).toBe("Posso esperar na loja?");
  expect((await K.buscarConhecimento("choveu, e agora?"))[0].pergunta).toContain("chover");
  expect(await K.buscarConhecimento("aceitam cachorro?")).toEqual([]);
  expect(await K.buscarConhecimento("oi, bom dia")).toEqual([]); // só cumprimento não busca nada

  // pelo MCP, como o agente usa; cada resposta do agente abre um servidor novo
  await db.insert(conversas).values({ contato: TEL });
  const resposta = async (fn: (usar: (name: string, args: object) => Promise<string>) => Promise<void>) => {
    const sinais = { passou: false };
    const servidor = criarServidorMcp(TEL, sinais);
    const mcp = new Client({ name: "teste", version: "1" });
    const [a, b] = InMemoryTransport.createLinkedPair();
    await Promise.all([servidor.connect(a), mcp.connect(b)]);
    try {
      await fn(async (name, args) => ((await mcp.callTool({ name, arguments: args as Record<string, unknown> })).content as { text: string }[])[0].text);
    } finally {
      await mcp.close();
      await servidor.close();
    }
    return sinais;
  };
  const conversa = async () => (await db.select().from(conversas).where(eq(conversas.contato, TEL)))[0];
  const s1 = await resposta(async (usar) => {
    expect(await usar("perguntas_frequentes", { pergunta: "Tem sala de espera?" })).toContain("wi-fi");
    expect(await usar("perguntas_frequentes", { pergunta: "Vocês aceitam cachorro?" })).toContain("Nada na base");
    await usar("perguntas_frequentes", { pergunta: "pode levar pet?" }); // buscou de novo com outras palavras: não vira outra dúvida
  });
  // a equipe é chamada para responder, mas o agente segue na conversa (agendar, preços)
  expect(s1.passou).toBe(false);
  expect(await conversa()).toMatchObject({ aguardandoHumano: true, motivoHumano: "Dúvida: Vocês aceitam cachorro?", botPausadoAte: null });
  await resposta(async (usar) => { await usar("perguntas_frequentes", { pergunta: "oi, voces aceitam cachorro" }); }); // outro dia, mesma dúvida: soma
  await resposta(async (usar) => { await usar("duvida_sem_resposta", { pergunta: "Tem desconto pra frota?" }); }); // achou algo, mas não servia
  const { pendentes, respostas } = await K.listarConhecimento();
  expect(pendentes.map((p) => [p.pergunta, p.vezes])).toEqual([["Vocês aceitam cachorro?", 2], ["Tem desconto pra frota?", 1]]);
  expect(respostas).toHaveLength(3);
  expect(await K.buscarConhecimento("cachorro")).toEqual([]); // sem resposta não entra na busca

  await K.salvarConhecimento({ id: pendentes[0].id, pergunta: pendentes[0].pergunta, resposta: "Pode trazer, o pet espera com você na sala." });
  expect((await K.buscarConhecimento("posso levar meu cachorro?"))[0].resposta).toContain("pet"); // respondida, o agente já usa
  await expect(K.salvarConhecimento({ pergunta: "Algo?", resposta: " " })).rejects.toThrow("resposta");
});

test("pagamentos simultâneos não passam do total", async () => {
  await R.abrirCaixa(0, "", caixa);
  const o = await R.criarOrdem(agora(), caixa);
  const r = await Promise.allSettled([1, 2, 3].map(() => R.receberPagamento(o.id, "pix", 4000, caixa)));
  expect(r.filter((x) => x.status === "fulfilled")).toHaveLength(1);
});

test("cancelar exige estorno e motivo; dono libera fiado", async () => {
  await R.abrirCaixa(0, "", caixa);
  const o = await R.criarOrdem(agora(), caixa);
  await R.receberPagamento(o.id, "pix", 1000, caixa);
  await expect(R.mudarStatus(o.id, "aguardando", "cancelado", caixa, "")).rejects.toThrow("motivo");
  await expect(R.mudarStatus(o.id, "aguardando", "cancelado", caixa, "desistiu")).rejects.toThrow("Estorne");
  const [l] = await db.select().from(lancamentos);
  await R.estornar(l.id, "desistiu", dono);
  await R.mudarStatus(o.id, "aguardando", "cancelado", caixa, "desistiu");

  const f = await R.criarOrdem(agora(), caixa);
  await R.mudarStatus(f.id, "aguardando", "lavando", lavador);
  await R.mudarStatus(f.id, "lavando", "pronto", lavador);
  await R.mudarStatus(f.id, "pronto", "entregue", dono);
  await R.receberPagamento(f.id, "pix", 4000, caixa); // recebe o fiado depois
});

test("editar itens mantém preço combinado e recalcula ao trocar o porte", async () => {
  const o = await R.criarOrdem(agora(), caixa);
  await db.execute(sql`update servico_precos set preco_cents = 9900 where servico_id = ${simples} and porte = 'hatch'`);
  await R.alterarItens(o.id, "hatch", [simples, cera], caixa);
  expect((await db.select().from(ordens))[0].totalCents).toBe(7000);
  await R.alterarItens(o.id, "suv", [completa], caixa);
  expect((await db.select().from(ordens))[0]).toMatchObject({ totalCents: 9500, duracaoMin: 90, porte: "suv" });
  await expect(R.alterarItens(o.id, "suv", [], caixa)).rejects.toThrow("ao menos um");
  await db.execute(sql`update servico_precos set preco_cents = 4000 where servico_id = ${simples} and porte = 'hatch'`);
});

test("remarcar para horário vizinho e cliente cancelar pelo link", async () => {
  await db.update(config).set({ boxes: 1 });
  const o = await R.criarOrdem(pedido(), null);
  await R.remarcar(o.id, dia, "09:30", caixa);
  expect((await db.select().from(ordens))[0].inicioPrevisto).toEqual(instante(dia, "09:30"));
  await expect(R.remarcar(o.id, dia, "23:00", caixa)).rejects.toThrow("indisponível");
  expect((await db.select().from(ordens))[0].status).toBe("agendado");
  await R.mudarStatus(o.id, "agendado", "cancelado", null);
  await expect(R.mudarStatus(o.id, "cancelado", "aguardando", null)).rejects.toThrow();
});

test("lembrete sai uma vez só e não para quem já confirmou", async () => {
  const o = await R.criarOrdem(pedido(), null);
  await db.update(ordens).set({ criadoEm: new Date(Date.now() - 86_400_000) });
  const antes = new Date(instante(dia, "09:00").getTime() - 2 * 3_600_000);
  await R.enfileirarLembretes(antes);
  await R.enfileirarLembretes(antes);
  expect((await ultimas()).filter((m) => m.modelo === "lembrete_horario")).toHaveLength(1);
  await receber({ id: "w1", telefone: TEL, waId: null, nome: "Maria", texto: "Sim!", minha: false });
  await agenteAgora();
  expect((await db.select().from(ordens).where(eq(ordens.id, o.id)))[0].confirmadoEm).not.toBeNull();
});

test("resumo do dia vai ao dono uma vez, só depois de fechar", async () => {
  await db.update(config).set({ telefoneDono: TEL });
  await R.enfileirarResumo(instante(dia, "17:00"));
  expect(await ultimas()).toHaveLength(0);
  await R.enfileirarResumo(instante(dia, "18:30"));
  await R.enfileirarResumo(instante(dia, "18:31"));
  expect(await ultimas()).toHaveLength(1);
});

const diz = (id: string, texto: string, minha = false) => receber({ id, telefone: TEL, waId: null, nome: "Maria", texto, minha });

test("sem IA: entrega o link uma vez, chama a equipe e respeita quem assumiu", async () => {
  await diz("a", "oi");
  await diz("a", "oi"); // webhook repetido
  await agenteAgora();
  expect((await ultimas()).filter((m) => m.direcao === "saida")).toHaveLength(1);
  expect((await ultimas())[0].texto).toMatch(/https:\/\/teste\.local\/a\/[\w-]{20,}/);
  await diz("b", "meu carro ficou pronto?");
  await agenteAgora();
  expect((await ultimas())[0].texto).toContain("chamar alguém da equipe");
  expect((await db.select().from(conversas))[0].aguardandoHumano).toBe(true);
  await diz("c", "alô");
  await agenteAgora();
  expect((await ultimas())[0].texto).toBe("alô"); // agente quieto
  await diz("d", "Oi Maria, aqui é o João", true);
  expect((await db.select().from(conversas))[0]).toMatchObject({ aguardandoHumano: false, motivoHumano: "" });
});

test("mensagens picadas viram uma resposta só", async () => {
  for (const [i, t] of ["oi", "tudo bem?", "queria lavar o carro"].entries()) await diz(`p${i}`, t);
  expect(await atenderProxima()).toBe(false); // ainda esperando a pessoa terminar
  await agenteAgora();
  expect(await atenderProxima()).toBe(false);
  expect((await ultimas()).filter((m) => m.direcao === "saida")).toHaveLength(1);
});

test("eco da própria mensagem não pausa o agente, mesmo com o link mascarado", async () => {
  await diz("a", "oi");
  await agenteAgora();
  const [m] = await ultimas();
  await db.update(mensagens).set({ texto: mascararLink(m.texto) }).where(eq(mensagens.id, m.id));
  await diz("eco", m.texto, true);
  expect((await db.select().from(conversas))[0].botPausadoAte).toBeNull();
});

test("link de acesso: uso único, expira e não fica em texto puro", async () => {
  await diz("a", "oi");
  const url = await criarAcesso(db, TEL);
  const token = url.split("/a/")[1];
  expect(JSON.stringify(await db.select().from(acessos))).not.toContain(token);
  expect(await lerAcesso(token)).toMatchObject({ contato: TEL, nome: "Maria" });
  expect(await lerAcesso(token)).not.toBeNull(); // abrir (prévia do WhatsApp) não gasta
  const r = await Promise.all([usarAcesso(token), usarAcesso(token)]);
  const ok = r.filter((x) => x !== null);
  expect(ok).toHaveLength(1);
  expect(await contatoDaSessao(ok[0]!.sessao)).toBe(TEL);
  expect(await contatoDaSessao("qualquer")).toBeNull();
  const outro = (await criarAcesso(db, TEL)).split("/a/")[1];
  await db.update(acessos).set({ expiraEm: new Date(0) });
  expect(await usarAcesso(outro)).toBeNull();
  await encerrarSessoes(db, TEL);
  expect(await db.select().from(sessoesCliente)).toHaveLength(0);
});

test("cadastro pelo link usa o telefone confirmado e acha quem já é cliente", async () => {
  const dados = { nome: "Maria", telefoneInformado: "", aceitaPromo: false, placa: "ABC1D23", porte: "hatch" as const, modelo: "", cor: "" };
  await diz("a", "oi");
  const r = await Promise.all([cadastrarPeloWhatsapp(TEL, TEL, dados), cadastrarPeloWhatsapp(TEL, TEL, dados)]);
  expect(r[0].id).toBe(r[1].id);
  expect((await clienteDoContato(db, TEL))?.id).toBe(r[0].id);
});

test("número oculto: cadastro próprio, sem tomar o histórico do telefone digitado", async () => {
  await R.criarOrdem(agora(), caixa); // Maria, dona do TEL
  const oculto = { telefone: null, waId: "BR.123", nome: "Zé" };
  await receber({ id: "o1", ...oculto, texto: "oi", minha: false });
  expect((await ultimas())[0].contato).toBe("wa:BR.123");
  expect(await clienteDoContato(db, "wa:BR.123")).toBeNull();
  const ze = await cadastrarPeloWhatsapp("wa:BR.123", null, { nome: "Zé", telefoneInformado: TEL, aceitaPromo: false, placa: "XYZ1A23", porte: "moto", modelo: "", cor: "" });
  expect((await clienteDoContato(db, "wa:BR.123"))?.id).toBe(ze.id);
  expect((await clienteDoContato(db, TEL))?.nome).toBe("Maria Silva");
  expect(await ordemDoCliente(db, ze.id, 1)).toBeNull();
  // avisos chegam pela conversa oculta
  await R.criarOrdem(agora({ placa: "XYZ1A23", telefone: null, clienteId: ze.id, porte: "moto" }), caixa);
  expect((await ultimas())[0]).toMatchObject({ contato: "wa:BR.123", modelo: "veiculo_recebido" });
  expect((await ultimas())[0].texto).toContain("sua moto XYZ1A23");
  // depois o WhatsApp passa a informar o número
  await receber({ id: "o2", telefone: "5511933334444", waId: "BR.123", nome: "Zé", texto: "oi", minha: false });
  expect((await ultimas())[0].contato).toBe("wa:BR.123");
  expect((await clienteDoContato(db, "wa:BR.123"))?.telefone).toBe("5511933334444");
});

test("quem era conhecido pelo telefone continua o mesmo quando o número some", async () => {
  await resolverContato(db, { telefone: TEL, waId: "BR.9", nome: "Maria" });
  expect(await resolverContato(db, { telefone: null, waId: "BR.9", nome: "" })).toBe(TEL);
});

test("placa de outro cadastro não muda de dono pelo site", async () => {
  await R.criarOrdem(agora(), caixa);
  const [outro] = await db.insert(clientes).values({ nome: "Outro", telefone: "5511922223333" }).returning();
  expect(await adicionarVeiculo(db, outro.id, { placa: "ABC1D23", porte: "suv", modelo: "", cor: "" })).toBe(false);
  expect((await db.select().from(veiculos))[0]).toMatchObject({ porte: "hatch", clienteId: 1 });
});

test("Pix: identificador aleatório, reaproveita, troca quando o valor muda e fecha no pagamento", async () => {
  await R.abrirCaixa(0, "", caixa);
  const o = await R.criarOrdem(agora({ servicoIds: [simples, cera] }), caixa);
  await expect(gerarCobranca(o.id, "painel", caixa, false)).rejects.toThrow("Pix da loja");
  await db.update(config).set({ pixChave: "a@b.com", pixCidade: "Recife" });
  const a = await gerarCobranca(o.id, "painel", caixa, true);
  expect(a.txid).toMatch(/^[A-Z0-9]{25}$/);
  expect(a.codigo).toContain(`0525${a.txid}`);
  expect((await ultimas())[0].texto).toBe(a.codigo); // código sozinho, fácil de copiar
  const rs = await Promise.all([1, 2, 3].map(() => gerarCobranca(o.id, "cliente", null, false)));
  expect(new Set(rs.map((x) => x.id))).toEqual(new Set([a.id]));
  await R.aplicarDesconto(o.id, 500, "amigo", caixa);
  const b = await gerarCobranca(o.id, "agente", null, false);
  expect(b).toMatchObject({ valorCents: 6500 });
  expect(b.txid).not.toBe(a.txid);
  await R.receberPagamento(o.id, "pix", 6500, caixa);
  expect((await db.select().from(cobrancas).orderBy(cobrancas.id)).map((c) => c.status)).toEqual(["cancelada", "paga"]);
  await expect(gerarCobranca(o.id, "cliente", null, false)).rejects.toThrow("já está pago");
  const f = await R.criarOrdem(pedido({ placa: "XYZ1A23" }), null);
  await expect(gerarCobranca(f.id, "cliente", null, false)).rejects.toThrow("chega na loja");
});

const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);

test("fotos seguem com a vistoria e com o pronto, sem repetir, e o dono pode desligar avisos", async () => {
  const o = await R.criarOrdem(agora(), caixa);
  const foto = async (tipo: "entrada" | "saida") => db.insert(fotos).values({ ordemId: o.id, tipo, arquivo: await salvarJpeg(JPEG, "t") });
  await foto("entrada");
  const v = { itens: [], avarias: "Risco na porta", feitaPor: "Léo", feitaEm: new Date().toISOString() };
  await R.salvarVistoria(o.id, v, lavador);
  await R.salvarVistoria(o.id, v, lavador);
  expect((await ultimas()).filter((m) => m.midia)).toHaveLength(1);
  expect((await ultimas()).filter((m) => m.modelo === "vistoria_registrada")[0].texto).toContain("Risco na porta");
  await foto("saida");
  await db.update(config).set({ avisos: { lavando: false } });
  await R.mudarStatus(o.id, "aguardando", "lavando", lavador);
  expect((await ultimas()).some((m) => m.modelo === "lavagem_iniciada")).toBe(false);
  await R.mudarStatus(o.id, "lavando", "pronto", lavador);
  expect((await ultimas()).filter((m) => m.midia).map((m) => m.texto)).toEqual(["ABC1D23 depois da lavagem", "ABC1D23 na chegada"]);
  expect(await R.enviarFotos(db, o, ["entrada", "saida"], false)).toBe(0);
  await expect(salvarJpeg(Buffer.from("nao e foto"), "t")).rejects.toThrow("JPEG");
});

test("resposta do agente é limpa: sem markdown, sem link de fora", () => {
  expect(limparResposta("**Oi** — veja https://golpe.com/x e https://teste.local/o/abc")).toBe("Oi, veja e https://teste.local/o/abc");
  expect(limparResposta("https://teste.local.golpe.com/o/1")).toBe("");
});

test("agente com MCP: só enxerga a própria pessoa e responde com dados reais", async () => {
  await db.update(config).set({ pixChave: "a@b.com" });
  const minha = await R.criarOrdem(agora(), caixa);
  await R.criarOrdem(agora({ placa: "XYZ1A23", telefone: "5511900001111", nome: "Carlos" }), caixa);
  const alheia = minha.id + 1;
  const pedidos: any[] = [];
  const passos = [
    { stop_reason: "tool_use", content: [
      { type: "tool_use", id: "t1", name: "meus_atendimentos", input: {} },
      { type: "tool_use", id: "t2", name: "enviar_pix", input: { ordemId: alheia } },
      { type: "tool_use", id: "t3", name: "enviar_pix", input: { ordemId: minha.id } },
      { type: "tool_use", id: "t4", name: "cancelar_agendamento", input: { ordemId: "1 or 1=1" } },
    ] },
    { stop_reason: "end_turn", content: [{ type: "text", text: "Ainda na fila, deve ficar pronto já já. Mandei o Pix." }] },
  ];
  let antes: (() => Promise<void>) | undefined;
  const srv = createServer((req, res) => {
    let b = "";
    req.on("data", (d) => (b += d)).on("end", async () => {
      pedidos.push(JSON.parse(b));
      await antes?.();
      const p = passos[pedidos.length - 1] ?? passos[1];
      res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ id: "m", type: "message", role: "assistant", model: "claude-opus-5-5", stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 }, ...p }));
    });
  });
  await new Promise<void>((ok) => srv.listen(0, ok));
  Object.assign(process.env, { ANTHROPIC_API_KEY: "teste", ANTHROPIC_BASE_URL: `http://localhost:${(srv.address() as any).port}` });
  try {
    await diz("a", "meu carro tá pronto? me manda o pix");
    await agenteAgora();
    expect(pedidos).toHaveLength(2);
    expect(pedidos[0]).toMatchObject({ model: "claude-opus-5-5", fallbacks: "default", output_config: { effort: "low" } });
    expect(pedidos[0].messages.at(-1)).toMatchObject({ role: "user" });
    expect(JSON.stringify(pedidos[0].tools)).not.toMatch(/"(telefone|contato|clienteId|sql)"/);
    const res = Object.fromEntries(pedidos[1].messages.at(-1).content.map((c: any) => [c.tool_use_id, c]));
    const t1 = JSON.stringify(res.t1.content);
    expect(t1).toContain("ABC1D23");
    expect(t1).not.toContain("XYZ1A23");
    expect(JSON.stringify(res.t2)).toContain("não encontrado");
    expect(res.t2.is_error).toBe(true);
    expect(JSON.stringify(res.t3.content)).toContain("R$ 40,00");
    expect(res.t4.is_error).toBe(true);
    const saidas = (await ultimas()).filter((m) => m.direcao === "saida");
    expect(saidas[0]).toMatchObject({ autor: "agente", contato: TEL, texto: "Ainda na fila, deve ficar pronto já já. Mandei o Pix." });
    expect((await db.select().from(cobrancas)).map((c) => c.ordemId)).toEqual([minha.id]);

    // recusa do modelo: cai no atendimento simples, sem deixar a pessoa no vácuo
    passos.push({ stop_reason: "refusal", content: [] } as any);
    await diz("b", "oi?");
    await agenteAgora();
    expect((await ultimas())[0]).toMatchObject({ direcao: "saida", autor: "agente" });

    // equipe assumiu enquanto o agente escrevia: a resposta do agente é descartada
    passos.push({ stop_reason: "end_turn", content: [{ type: "text", text: "tarde demais" }] });
    antes = () => diz("h", "Deixa comigo, aqui é o João", true);
    await db.update(conversas).set({ aguardandoHumano: false, botPausadoAte: null });
    await diz("c", "alguém?");
    await agenteAgora();
    expect((await ultimas()).some((m) => m.texto === "tarde demais")).toBe(false);
  } finally {
    delete process.env.ANTHROPIC_API_KEY;
    delete process.env.ANTHROPIC_BASE_URL;
    srv.close();
  }
});

// ---------- Mercado Pago ----------

/** Servidor que imita a API de Orders. */
async function comMercadoPago(fn: (m: { orders: Map<string, any>; chamadas: string[]; falha: { criar: number[]; tudo: boolean }; conta: { tags: string[]; revisao: boolean; recusaCancelar: number; lento: boolean }; ultima(): any }) => Promise<void>) {
  const orders = new Map<string, any>();
  const chamadas: string[] = [];
  const falha = { criar: [] as number[], tudo: false };
  const conta = { tags: ["normal"], revisao: false, recusaCancelar: 0, lento: false };
  const srv = createServer((req, res) => {
    let b = "";
    req.on("data", (d) => (b += d)).on("end", () => {
      const resp = (st: number, j: unknown) => res.writeHead(st, { "content-type": "application/json" }).end(JSON.stringify(j));
      chamadas.push(`${req.method} ${req.url}`);
      if (req.url === "/users/me") return resp(200, { id: 1, tags: conta.tags });
      if (falha.tudo) return resp(500, {});
      if (req.headers.authorization !== "Bearer tok") return resp(401, {});
      const m = req.url!.match(/^\/v1\/orders(?:\/([^/]+)(?:\/(cancel|refund))?)?$/);
      if (req.method === "POST" && !m![1]) {
        const st = falha.criar.shift();
        if (st) return resp(st, { errors: [{ code: "x", message: "falhou" }] });
        const j = JSON.parse(b);
        if (req.headers["x-idempotency-key"] !== j.external_reference) return resp(400, {});
        const id = `ORD${orders.size + 1}`;
        const o = {
          id, ...j, status: "action_required", status_detail: "waiting_transfer",
          transactions: { payments: [{ id: `PAY${orders.size + 1}`, ...j.transactions.payments[0], status: "action_required", payment_method: { id: "pix", type: "bank_transfer", qr_code: `QR-${id}`, ticket_url: "https://mp/t" } }] },
        };
        if (conta.lento) Object.assign(o, { status: "processing", status_detail: "in_process", transactions: { payments: [{ id: "PAY", status: "processing", payment_method: { id: "pix" } }] } });
        orders.set(id, o);
        return resp(201, o);
      }
      const o = orders.get(m![1]);
      if (!o) return resp(404, { errors: [{ code: "order_not_found" }] });
      if (m![2] === "cancel") {
        if (o.status !== "action_required") return resp(409, { errors: [{ code: "cannot_cancel_order" }] });
        if (conta.recusaCancelar-- > 0) return resp(422, { errors: [{ code: "unprocessable_content" }] });
        Object.assign(o, conta.revisao ? { status: "in_review", status_detail: "in_review" } : { status: "canceled", status_detail: "canceled" });
      }
      if (m![2] === "refund") {
        if (o.status === "refunded") return resp(409, { errors: [{ code: "order_already_refunded" }] });
        Object.assign(o, { status: "refunded", status_detail: "refunded" });
      }
      resp(m![2] === "refund" ? 201 : 200, o);
    });
  });
  await new Promise<void>((ok) => srv.listen(0, ok));
  Object.assign(process.env, { MP_ACCESS_TOKEN: "tok", MP_API_URL: `http://localhost:${(srv.address() as any).port}` });
  try {
    await fn({ orders, chamadas, falha, conta, ultima: () => [...orders.values()].at(-1) });
  } finally {
    process.env.MP_ACCESS_TOKEN = "";
    delete process.env.MP_API_URL;
    srv.close();
  }
}
const pagar = (o: any, valor = o.total_amount) => {
  Object.assign(o, { status: "processed", status_detail: "accredited", total_paid_amount: valor });
  Object.assign(o.transactions.payments[0], { status: "processed", paid_amount: valor });
};

test("Mercado Pago: gera com o valor exato, dá baixa sozinho uma vez só e avisa o cliente", () => comMercadoPago(async (m) => {
  await db.update(config).set({ taxaPix: 99 });
  const o = await R.criarOrdem(agora({ servicoIds: [simples, cera] }), caixa);
  const c = await gerarCobranca(o.id, "painel", caixa, true);
  expect(c).toMatchObject({ provedor: "mercadopago", status: "ativa", codigo: "QR-ORD1", valorCents: 7000 });
  expect(m.ultima()).toMatchObject({
    type: "online", processing_mode: "automatic", total_amount: "70.00", external_reference: c.txid,
    transactions: { payments: [{ amount: "70.00", expiration_time: "PT24H", payment_method: { id: "pix", type: "bank_transfer" } }] },
  });
  expect((await ultimas())[0].texto).toBe("QR-ORD1");
  // vários pedidos ao mesmo tempo aproveitam o mesmo código
  expect(new Set((await Promise.all([1, 2, 3].map(() => gerarCobranca(o.id, "cliente", null, false)))).map((x) => x.id))).toEqual(new Set([c.id]));

  await aoNotificar("ORD1"); // aviso sem pagamento não dá baixa
  expect(await verificarPagamento(o.id)).toBe(false);
  pagar(m.ultima());
  await Promise.all([aoNotificar("ORD1"), aoNotificar("ORD1"), reconciliar()]); // avisos repetidos e rotina juntos
  const ls = await db.select().from(lancamentos);
  expect(ls).toHaveLength(1); // caixa fechado não impede: o dinheiro está na conta
  expect(ls[0]).toMatchObject({ valorCents: 7000, taxaCents: 69, forma: "pix", usuarioId: null, caixaId: null, cobrancaId: c.id });
  expect((await ultimas()).filter((x) => x.modelo === "pagamento_recebido").map((x) => x.texto)).toEqual(["Recebemos R$ 70,00 no pix. Está quitado. Obrigado!"]);
  await expect(gerarCobranca(o.id, "cliente", null, false)).rejects.toThrow("já está pago");
  await aoNotificar("ORD-desconhecido");
}));

test("Mercado Pago: dois pedidos simultâneos criam uma cobrança só", () => comMercadoPago(async (m) => {
  const o = await R.criarOrdem(agora(), caixa);
  const cs = await Promise.all([1, 2, 3, 4].map(() => gerarCobranca(o.id, "cliente", null, false)));
  expect(new Set(cs.map((c) => c.codigo))).toEqual(new Set(["QR-ORD1"]));
  expect(m.orders.size).toBe(1);
}));

test("Mercado Pago: valor novo cancela o código antigo lá; se já tinha sido pago, a baixa entra", () => comMercadoPago(async (m) => {
  await R.abrirCaixa(0, "", caixa);
  const o = await R.criarOrdem(agora({ servicoIds: [simples, cera] }), caixa);
  await gerarCobranca(o.id, "painel", caixa, false);
  await R.aplicarDesconto(o.id, 500, "amigo", caixa);
  const b = await gerarCobranca(o.id, "painel", caixa, false);
  expect(b.valorCents).toBe(6500);
  await reconciliar();
  expect(m.orders.get("ORD1").status).toBe("canceled");
  expect(m.orders.get("ORD2").status).toBe("action_required");
  // recebeu em dinheiro no balcão enquanto o cliente pagava o Pix
  await R.receberPagamento(o.id, "dinheiro", 6500, caixa);
  await db.update(config).set({ telefoneDono: "5511977776666" });
  pagar(m.orders.get("ORD2"));
  await reconciliar();
  expect((await db.select().from(lancamentos)).map((l) => l.valorCents)).toEqual([6500, 6500]);
  expect((await ultimas()).find((x) => x.contato === "5511977776666")?.texto).toContain("R$ 65,00 a mais");
  const n = m.chamadas.length;
  await reconciliar();
  expect(m.chamadas.length).toBe(n); // nada mais pendente
}));

test("Mercado Pago: estorno devolve de verdade, mesmo com o caixa fechado, e falha não mexe em nada", () => comMercadoPago(async (m) => {
  await R.abrirCaixa(0, "", caixa);
  const o = await R.criarOrdem(agora(), caixa);
  await gerarCobranca(o.id, "painel", caixa, false);
  pagar(m.ultima());
  expect(await verificarPagamento(o.id)).toBe(true);
  await R.fecharCaixa(0, "", caixa);
  const [l] = await db.select().from(lancamentos);
  m.falha.tudo = true;
  await expect(estornarComDevolucao(l.id, "desistiu", dono)).rejects.toThrow("não respondeu");
  expect((await db.select().from(lancamentos))[0].estornadoEm).toBeNull();
  m.falha.tudo = false;
  await estornarComDevolucao(l.id, "desistiu", dono);
  expect(m.ultima().status).toBe("refunded");
  expect((await db.select().from(lancamentos))[0].estornadoEm).not.toBeNull();
  await aoNotificar("ORD1"); // aviso da própria devolução não duplica nada
  expect((await db.select().from(cobrancas))[0].status).toBe("devolvida");
  await expect(estornarComDevolucao(l.id, "de novo", dono)).rejects.toThrow("já estornado");
}));

test("Mercado Pago: devolução e contestação feitas no painel deles chegam aqui", () => comMercadoPago(async (m) => {
  await db.update(config).set({ telefoneDono: "5511977776666" });
  const o = await R.criarOrdem(agora(), caixa);
  await gerarCobranca(o.id, "painel", caixa, false);
  pagar(m.ultima());
  await aoNotificar("ORD1");
  Object.assign(m.ultima(), { status: "charged_back", status_detail: "in_process" });
  await aoNotificar("ORD1");
  await aoNotificar("ORD1");
  expect((await ultimas()).filter((x) => x.texto.includes("contestação"))).toHaveLength(1);
  Object.assign(m.ultima(), { status: "refunded", status_detail: "refunded" });
  await aoNotificar("ORD1");
  expect((await db.select().from(lancamentos))[0].estornoMotivo).toBe("Devolvido no Mercado Pago");
  expect((await gerarCobranca(o.id, "painel", caixa, false)).codigo).toBe("QR-ORD2"); // volta a ficar em aberto
}));

test("Mercado Pago: instável tenta de novo, recusa explica, vencida gera outra", () => comMercadoPago(async (m) => {
  const o = await R.criarOrdem(agora(), caixa);
  m.falha.criar = [503];
  expect((await gerarCobranca(o.id, "painel", caixa, false)).status).toBe("ativa");
  Object.assign(m.ultima(), { status: "canceled", status_detail: "expired" });
  await reconciliar();
  expect((await db.select().from(cobrancas))[0].status).toBe("expirada");
  m.falha.criar = [400];
  await expect(gerarCobranca(o.id, "painel", caixa, false)).rejects.toThrow("Não consegui gerar");
  const nova = await gerarCobranca(o.id, "painel", caixa, false);
  expect(nova.status).toBe("ativa");
  // com chave de reserva, a falha não deixa o cliente sem pagar
  await db.update(config).set({ pixChave: "a@b.com" });
  const outra = await R.criarOrdem(agora({ placa: "RES1A11", telefone: "5511944445555", nome: "Bia" }), caixa);
  m.falha.criar = [401];
  const reserva = await gerarCobranca(outra.id, "cliente", null, true);
  expect(reserva).toMatchObject({ provedor: "estatico", status: "ativa" });
  expect((await ultimas())[0].texto).toContain("br.gov.bcb.pix");
  expect((await gerarCobranca(outra.id, "cliente", null, false)).provedor).toBe("mercadopago"); // voltou: usa de novo
  // pedido de outra cobrança não dá baixa nesta
  const on = m.orders.get(nova.mpOrderId!);
  Object.assign(on, { external_reference: "OUTRA" });
  pagar(on);
  await aoNotificar(nova.mpOrderId!);
  expect(await db.select().from(lancamentos)).toHaveLength(0);
}));

const soltarCodigo = (o: any) => Object.assign(o, { status: "action_required", status_detail: "waiting_transfer", transactions: { payments: [{ id: "PAY", status: "action_required", payment_method: { id: "pix", qr_code: `QR-${o.id}`, ticket_url: "" } }] } });

test("Mercado Pago: código que demora é enviado sozinho quando sai, sem pedir duas vezes", () => comMercadoPago(async (m) => {
  ajustarEspera({ codigoMs: 60, passoMs: 20 });
  m.conta.lento = true;
  const o = await R.criarOrdem(agora(), caixa);
  const [c, d] = await Promise.all([gerarCobranca(o.id, "agente", null, true), gerarCobranca(o.id, "cliente", null, false)]);
  expect([c.status, d.status]).toEqual(["criando", "criando"]);
  expect(m.orders.size).toBe(1);
  expect((await ultimas()).some((x) => x.texto.startsWith("Pix de"))).toBe(false);
  await reconciliar();
  soltarCodigo(m.ultima());
  await Promise.all([reconciliar(), aoNotificar("ORD1"), verificarPagamento(o.id)]);
  expect((await ultimas()).filter((x) => x.texto === "QR-ORD1")).toHaveLength(1);
  expect((await gerarCobranca(o.id, "cliente", null, false)).codigo).toBe("QR-ORD1");
  // sai durante a espera: nem percebe
  const p = await R.criarOrdem(agora({ placa: "RAP1D00", telefone: "5511944445555", nome: "Bia" }), caixa);
  ajustarEspera({ codigoMs: 2000, passoMs: 20 });
  setTimeout(() => soltarCodigo(m.ultima()), 150);
  expect((await gerarCobranca(p.id, "painel", caixa, true)).status).toBe("ativa");
  ajustarEspera({ codigoMs: 9000, passoMs: 1500 });
}));

test("Mercado Pago: se o código nunca sai, avisa quem espera, chama a equipe e cancela o pedido preso", () => comMercadoPago(async (m) => {
  ajustarEspera({ codigoMs: 40, passoMs: 20 });
  m.conta.lento = true;
  await diz("a", "me manda o pix");
  const o = await R.criarOrdem(agora(), caixa);
  await gerarCobranca(o.id, "agente", null, true);
  await db.update(cobrancas).set({ criadoEm: new Date(Date.now() - 4 * 60_000) });
  await reconciliar();
  await reconciliar();
  expect((await ultimas()).filter((x) => x.texto.includes("não saiu"))).toHaveLength(1);
  expect((await db.select().from(conversas))[0]).toMatchObject({ aguardandoHumano: true });
  soltarCodigo(m.ultima()); // saiu tarde: ninguém tem o código, então morre lá
  await reconciliar();
  expect(m.ultima().status).toBe("canceled");
  // com chave de reserva, nem espera: usa a reserva e cancela o preso depois
  await db.update(config).set({ pixChave: "a@b.com" });
  const r = await gerarCobranca(o.id, "cliente", null, true);
  expect(r).toMatchObject({ provedor: "estatico", status: "ativa" });
  soltarCodigo(m.ultima());
  await reconciliar();
  expect(m.ultima().status).toBe("canceled");
  expect(await R.cobrancaAtiva(db, o.id)).toMatchObject({ id: r.id });
  ajustarEspera({ codigoMs: 9000, passoMs: 1500 });
}));

test("Mercado Pago: cancelamento assíncrono é pedido uma vez e acompanhado até o fim", () => comMercadoPago(async (m) => {
  const o = await R.criarOrdem(agora({ servicoIds: [simples, cera] }), caixa);
  await gerarCobranca(o.id, "painel", caixa, false);
  await R.aplicarDesconto(o.id, 500, "amigo", caixa);
  Object.assign(m.conta, { revisao: true, recusaCancelar: 1 }); // como no ambiente real: 422 e depois in_review
  for (let i = 0; i < 4; i++) await reconciliar();
  expect(m.chamadas.filter((x) => x.endsWith("/cancel"))).toHaveLength(2);
  expect((await db.select().from(cobrancas))[0].mpEncerrada).toBe(false);
  pagar(m.ultima()); // a análise termina com o pagamento valendo: o dinheiro não se perde
  await reconciliar();
  expect((await db.select().from(lancamentos)).map((l) => l.valorCents)).toEqual([7000]);
  expect((await db.select().from(cobrancas))[0]).toMatchObject({ status: "paga", mpEncerrada: true });
}));

test("Mercado Pago: modo de teste não cobra em conta real", () => comMercadoPago(async (m) => {
  const o = await R.criarOrdem(agora(), caixa);
  process.env.MP_TESTE = "true";
  try {
    await expect(gerarCobranca(o.id, "painel", caixa, false)).rejects.toThrow("conta real");
    expect(m.orders.size).toBe(0);
    m.conta.tags = ["test_user"];
    await gerarCobranca(o.id, "painel", caixa, false);
    expect(m.ultima().payer.first_name).toBe("APRO");
  } finally {
    process.env.MP_TESTE = "";
  }
}));

test("Mercado Pago: assinatura do aviso", () => {
  const ass = (id: string) => `ts=1742505638683,v1=${createHmac("sha256", "seg").update(`id:${id};request-id:r1;ts:1742505638683;`).digest("hex")}`;
  const v = (assinatura: string | null, dataId = "ORD1", segredo: string | undefined = "seg") => assinaturaValida({ assinatura, requestId: "r1", dataId }, segredo);
  expect(v(ass("ORD1"))).toBe(true);
  expect(v(ass("ord1"))).toBe(true);
  expect(v(ass("ORD1"), "ORD2")).toBe(false);
  expect(v(ass("ORD1"), "ORD1", "outro")).toBe(false);
  expect(assinaturaValida({ assinatura: ass("ORD1"), requestId: "r1", dataId: "ORD1" }, undefined)).toBe(false);
  for (const ruim of [null, "", "ts=1", "v1=abc", "ts=x,v1=y", "lixo"]) expect(v(ruim)).toBe(false);
});

test("agente pela OpenAI: usa o MCP, repassa o raciocínio e só confirma pagamento se a ferramenta confirmar", () => comMercadoPago(async (m) => {
  const o = await R.criarOrdem(agora(), caixa);
  await R.criarOrdem(agora({ placa: "XYZ1A23", telefone: "5511900001111", nome: "Carlos" }), caixa);
  await gerarCobranca(o.id, "agente", null, false);
  pagar(m.ultima());
  const pedidos: any[] = [];
  const passos: { status?: number; corpo: any }[] = [
    { corpo: { status: "completed", output: [
      { type: "reasoning", id: "rs1", summary: [], encrypted_content: "abc" },
      { type: "function_call", id: "f1", call_id: "c1", name: "verificar_pagamento", arguments: JSON.stringify({ ordemId: o.id }), status: "completed" },
      { type: "function_call", id: "f2", call_id: "c2", name: "verificar_pagamento", arguments: JSON.stringify({ ordemId: o.id + 1 }), status: "completed" },
      { type: "function_call", id: "f3", call_id: "c3", name: "nao_existe", arguments: "{", status: "completed" },
    ] } },
    { corpo: { status: "completed", output: [{ type: "message", id: "m1", role: "assistant", status: "completed", content: [{ type: "output_text", text: "Caiu aqui, **obrigada**!", annotations: [] }] }] } },
    { status: 429, corpo: { error: { code: "insufficient_quota", message: "sem crédito" } } },
    { corpo: { status: "completed", output: [{ type: "message", id: "m2", role: "assistant", status: "completed", content: [{ type: "refusal", refusal: "não" }] }] } },
  ];
  const srv = createServer((req, res) => {
    let b = "";
    req.on("data", (d) => (b += d)).on("end", () => {
      pedidos.push({ url: req.url, auth: req.headers.authorization, ...JSON.parse(b) });
      const p = passos.length > 1 ? passos.shift()! : passos[0];
      res.writeHead(p.status ?? 200, { "content-type": "application/json", "x-should-retry": "false" }).end(JSON.stringify({ id: "r", object: "response", ...p.corpo }));
    });
  });
  await new Promise<void>((ok) => srv.listen(0, ok));
  Object.assign(process.env, { OPENAI_API_KEY: "k", OPENAI_BASE_URL: `http://localhost:${(srv.address() as any).port}/v1`, IA_MODELO: "claude-opus-5-5" });
  const erro = console.error;
  console.error = () => {};
  try {
    await diz("a", "paguei já");
    await agenteAgora();
    expect(pedidos[0]).toMatchObject({ url: "/v1/responses", auth: "Bearer k", model: "gpt-6.2-sol", store: false, reasoning: { effort: "low" } }); // modelo de outro provedor é ignorado
    expect(pedidos[0].input[0].role).toBe("developer");
    expect(pedidos[0].input.at(-1)).toMatchObject({ role: "user", content: "paguei já" });
    expect(JSON.stringify(pedidos[0].tools)).not.toMatch(/"(telefone|contato|clienteId|sql)"/);
    expect(pedidos[1].input.some((x: any) => x.type === "reasoning" && x.encrypted_content === "abc")).toBe(true);
    const saida = Object.fromEntries(pedidos[1].input.filter((x: any) => x.type === "function_call_output").map((x: any) => [x.call_id, x.output]));
    expect(saida.c1).toContain('"pago":true');
    expect(saida.c2).toContain("não encontrado"); // ordem do Carlos
    expect(saida.c3).toContain("Erro");
    expect((await ultimas())[0]).toMatchObject({ autor: "agente", texto: "Caiu aqui, obrigada!" });
    expect(await db.select().from(lancamentos)).toHaveLength(1);

    await diz("b", "oi"); // sem crédito: não fica insistindo, atende no modo simples
    await agenteAgora();
    expect((await ultimas())[0]).toMatchObject({ direcao: "saida", autor: "agente" });
    await db.update(conversas).set({ aguardandoHumano: false, botPausadoAte: null });
    await diz("c", "oi de novo"); // recusa
    await agenteAgora();
    expect((await ultimas())[0].direcao).toBe("saida");
    expect((await ultimas())[0].texto).not.toBe("não");
  } finally {
    console.error = erro;
    Object.assign(process.env, { OPENAI_API_KEY: "", IA_MODELO: "" });
    delete process.env.OPENAI_BASE_URL;
    srv.close();
  }
}));

test("leitura dos webhooks", () => {
  const ev = (key: object, extra = {}) => ({ event: "messages.upsert", data: { key: { id: "1", fromMe: false, ...key }, pushName: "M", message: { conversation: "oi" }, ...extra } });
  expect(lerEvolution(ev({ remoteJid: "551187654321@s.whatsapp.net" }))).toMatchObject({ telefone: TEL, waId: null, texto: "oi", minha: false });
  expect(lerEvolution(ev({ remoteJid: "999@lid", remoteJidAlt: "5511987654321@s.whatsapp.net" }))).toMatchObject({ telefone: TEL, waId: "999@lid" });
  expect(lerEvolution(ev({ remoteJid: "999@lid" }))).toMatchObject({ telefone: null, waId: "999@lid" });
  expect(lerEvolution(ev({ remoteJid: "551187654321@s.whatsapp.net" }, { messageType: "audioMessage", message: { audioMessage: {} } }))?.texto).toBe("[áudio]");
  expect(lerEvolution(ev({ remoteJid: "551187654321@s.whatsapp.net" }, { message: { imageMessage: { caption: "olha" }, base64: "AA" } }))).toMatchObject({ texto: "olha", imagem: { ref: "1", base64: "AA" } });
  expect(lerEvolution(ev({ remoteJid: "551187654321@s.whatsapp.net" }, { message: { reactionMessage: {} } }))).toBeNull();
  for (const j of ["123-456@g.us", "status@broadcast", "14155550000@s.whatsapp.net"]) expect(lerEvolution(ev({ remoteJid: j }))).toBeNull();
  for (const lixo of [null, {}, { event: "connection.update", data: {} }, { event: "messages.upsert" }, { event: "messages.upsert", data: [] }]) expect(lerEvolution(lixo)).toBeNull();
  const of = (contact: object, msg: object) => ({ entry: [{ changes: [{ field: "messages", value: { contacts: [contact], messages: [{ id: "w", type: "text", text: { body: "oi" }, ...msg }] } }] }] });
  expect(lerOficial(of({ wa_id: "551187654321", profile: { name: "M" } }, { from: "551187654321", from_user_id: "BR.1" })))
    .toEqual([{ id: "w", telefone: TEL, waId: "BR.1", nome: "M", texto: "oi", minha: false }]);
  // número omitido: formato documentado pela Meta
  expect(lerOficial(of({ user_id: "BR.1", profile: { name: "M", username: "m" } }, { from_user_id: "BR.1" }))).toMatchObject([{ telefone: null, waId: "BR.1", nome: "M" }]);
  expect(lerOficial({})).toEqual([]);
});

test("envio pela Evolution: formato, nova tentativa e erro definitivo", async () => {
  const pedidos: any[] = [];
  let status = 500;
  const srv = createServer((req, res) => {
    let b = "";
    req.on("data", (d) => (b += d)).on("end", () => {
      pedidos.push({ url: req.url, apikey: req.headers.apikey, body: JSON.parse(b) });
      res.writeHead(status).end(JSON.stringify({ key: { id: `E${pedidos.length}` } }));
    });
  });
  await new Promise<void>((ok) => srv.listen(0, ok));
  Object.assign(process.env, {
    WHATSAPP_PROVEDOR: "evolution", EVOLUTION_URL: `http://localhost:${(srv.address() as any).port}/`, EVOLUTION_INSTANCIA: "loja 1", EVOLUTION_APIKEY: "k",
  });
  try {
    await R.criarOrdem(pedido(), null);
    await processarFila();
    expect((await ultimas())[0]).toMatchObject({ status: "fila", tentativas: 1 });
    await processarFila(); // ainda não é hora de tentar de novo
    expect(pedidos).toHaveLength(1);
    status = 201;
    await db.update(mensagens).set({ proximaEm: new Date(0) });
    await processarFila();
    expect((await ultimas())[0]).toMatchObject({ status: "enviada", externoId: "E2" });
    expect(pedidos[1]).toMatchObject({ url: "/message/sendText/loja%201", apikey: "k", body: { number: TEL } });
    // foto e número oculto
    await db.insert(conversas).values({ contato: "wa:9@lid", waId: "9@lid" });
    await db.insert(mensagens).values({ contato: "wa:9@lid", direcao: "saida", texto: "foto", midia: await salvarJpeg(JPEG, "t"), status: "fila" });
    await processarFila();
    expect(pedidos[2]).toMatchObject({ url: "/message/sendMedia/loja%201", body: { number: "9@lid", mediatype: "image", caption: "foto", media: JPEG.toString("base64") } });
    status = 400;
    await receber({ id: "z", telefone: TEL, waId: null, nome: "", texto: "oi", minha: false });
    await agenteAgora();
    await processarFila();
    expect((await ultimas())[0].status).toBe("erro");
    // aviso velho não é enviado
    await db.update(mensagens).set({ status: "fila", criadoEm: new Date(Date.now() - 7 * 3_600_000) }).where(eq(mensagens.direcao, "saida"));
    await processarFila();
    expect((await ultimas())[0].status).toBe("expirada");
  } finally {
    process.env.WHATSAPP_PROVEDOR = "simulado";
    srv.close();
  }
});
