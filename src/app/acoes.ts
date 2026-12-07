"use server";

import { and, count, eq, inArray, ne } from "drizzle-orm";
import { redirect } from "next/navigation";
import { z } from "zod";
import {
  bloqueios, clientes, config, conversas, db, fotos, mensagens, ordens, papelEnum, porteEnum, servicoPrecos, servicos, sessoes, usuarios, veiculos,
  type Horarios, type Papel,
} from "@/db";
import { acao, acaoPublica } from "@/lib/acao";
import { encerrarSessao, iniciarSessao, ipCliente } from "@/lib/auth";
import { salvarJpeg } from "@/lib/arquivos";
import { AVISOS } from "@/lib/avisos";
import * as c from "@/lib/campos";
import * as K from "@/lib/conhecimento";
import { estornarComDevolucao, gerarCobranca, verificarPagamento } from "@/lib/cobrancas";
import { encerrarSessoes } from "@/lib/contatos";
import { permitido, zerarLimite } from "@/lib/limite";
import * as R from "@/lib/ordens";
import { conferirSenha, gerarHash } from "@/lib/senha";
import { dataLocal } from "@/lib/tempo";
import { CATEGORIAS_DESPESA, ErroNegocio, reais, telefoneBR } from "@/lib/util";
import { receber } from "@/lib/whatsapp/entrada";
import { enfileirar } from "@/lib/whatsapp/fila";
import { provedor } from "@/lib/whatsapp/provedores";
import { randomUUID } from "node:crypto";

const TODOS: Papel[] = ["dono", "caixa", "lavador"];
const RECEPCAO: Papel[] = ["dono", "caixa"];
const DONO: Papel[] = ["dono"];

const senha = z.string().min(8, "A senha precisa de pelo menos 8 caracteres.").max(200);
const login = z.string().trim().toLowerCase().regex(/^[a-z0-9._-]{3,30}$/, "Usuário: 3 a 30 letras minúsculas ou números.");

// ---------- Acesso ----------

export const entrar = acaoPublica(async (fd) => {
  const d = c.ler(z.object({ login: z.string().trim().toLowerCase().max(60), senha: z.string().max(200) }), fd);
  const chave = `login:${await ipCliente()}:${d.login}`;
  if (!permitido(chave, 8, 15 * 60_000)) throw new ErroNegocio("Muitas tentativas. Aguarde 15 minutos.");
  const [u] = await db.select().from(usuarios).where(and(eq(usuarios.login, d.login), eq(usuarios.ativo, true)));
  // Confere mesmo sem usuário, para o tempo de resposta não revelar quem existe.
  const ok = await conferirSenha(d.senha, u?.senhaHash ?? "00:" + "00".repeat(64));
  if (!u || !ok) throw new ErroNegocio("Usuário ou senha incorretos.");
  zerarLimite(chave);
  await iniciarSessao(u.id);
  redirect("/painel");
});

export async function sair() {
  await encerrarSessao();
  redirect("/entrar");
}

export const criarDono = acaoPublica(async (fd) => {
  if (!permitido(`setup:${await ipCliente()}`, 10, 15 * 60_000)) throw new ErroNegocio("Muitas tentativas. Aguarde 15 minutos.");
  const d = c.ler(z.object({ nome: c.obrigatorio("seu nome"), login, senha, codigo: c.texto() }), fd);
  const codigo = process.env.SETUP_CODIGO;
  if (!codigo && process.env.NODE_ENV === "production") throw new ErroNegocio("Defina SETUP_CODIGO no servidor.");
  if (codigo && d.codigo !== codigo) throw new ErroNegocio("Código de instalação incorreto.");
  const senhaHash = await gerarHash(d.senha);
  const u = await db.transaction(async (tx) => {
    await tx.select().from(config).for("update"); // um primeiro acesso por vez
    const [{ n }] = await tx.select({ n: count() }).from(usuarios);
    if (n) throw new ErroNegocio("O sistema já tem usuário. Entre normalmente.");
    return (await tx.insert(usuarios).values({ nome: d.nome, login: d.login, senhaHash, papel: "dono" }).returning())[0];
  });
  await iniciarSessao(u.id);
  redirect("/painel");
});

export const trocarSenha = acao(TODOS, async (fd, u) => {
  const d = c.ler(z.object({ atual: z.string().max(200), nova: senha }), fd);
  if (!permitido(`senha:${u.id}`, 8, 15 * 60_000)) throw new ErroNegocio("Muitas tentativas. Aguarde 15 minutos.");
  const [x] = await db.select().from(usuarios).where(eq(usuarios.id, u.id));
  if (!(await conferirSenha(d.atual, x.senhaHash))) throw new ErroNegocio("Senha atual incorreta.");
  await db.update(usuarios).set({ senhaHash: await gerarHash(d.nova) }).where(eq(usuarios.id, u.id));
  await db.delete(sessoes).where(eq(sessoes.usuarioId, u.id));
  await iniciarSessao(u.id);
  return "Senha alterada.";
});

// ---------- Site do cliente ----------

const veiculoPedido = {
  placa: c.placa, porte: c.porte, modelo: c.texto(60), cor: c.texto(30), obs: c.texto(500),
  servicoIds: z.array(c.id).min(1, "Escolha ao menos um serviço.").max(20),
};

export const agendarSite = acaoPublica(async (fd) => {
  if (!(await R.lerConfig()).formularioPublico) throw new ErroNegocio("O agendamento é feito pelo WhatsApp.");
  if (fd.get("site")) throw new ErroNegocio("Não foi possível agendar."); // campo-isca para robôs
  const d = c.ler(z.object({ ...veiculoPedido, nome: c.obrigatorio("seu nome", 80), telefone: c.telefone, data: c.data, hora: c.hora }), fd, ["servicoIds"]);
  if (!permitido(`agendar:${await ipCliente()}`, 6, 3_600_000)) throw new ErroNegocio("Muitas tentativas. Tente mais tarde ou chame no WhatsApp.");
  const o = await R.criarOrdem({ ...d, tipo: "agendado" }, null);
  redirect(`/o/${o.token}`);
});

async function ordemDoToken(fd: FormData) {
  const token = z.uuid("Link inválido.").parse(fd.get("token"));
  const [o] = await db.select().from(ordens).where(eq(ordens.token, token));
  if (!o) throw new ErroNegocio("Link inválido.");
  return o;
}

export const cancelarSite = acaoPublica(async (fd) => {
  const o = await ordemDoToken(fd);
  if (o.status !== "agendado") throw new ErroNegocio("Este horário não pode mais ser cancelado por aqui.");
  await R.mudarStatus(o.id, "agendado", "cancelado", null);
  return "Horário cancelado.";
});

export const avaliarSite = acaoPublica(async (fd) => {
  const o = await ordemDoToken(fd);
  const d = c.ler(z.object({ nota: c.inteiro(1, 5, "Nota"), texto: c.texto(500) }), fd);
  await R.avaliar(o.token, d.nota, d.texto);
  return "Obrigado pela avaliação!";
});

export const pixSite = acaoPublica(async (fd) => {
  const o = await ordemDoToken(fd);
  if (!permitido(`pix:${o.id}`, 10, 3_600_000)) throw new ErroNegocio("Aguarde um pouco para gerar de novo.");
  await gerarCobranca(o.id, "cliente", null, false);
  return "Código gerado.";
});

// ---------- Operação ----------

export const novaOrdem = acao(RECEPCAO, async (fd, u) => {
  const base = { ...veiculoPedido, nome: c.obrigatorio("o nome do cliente", 80), telefone: c.telefoneOpcional, clienteId: c.id.optional() };
  if (!fd.get("clienteId")) fd.delete("clienteId");
  const n: R.NovaOrdem = fd.get("quando") === "agendado"
    ? { ...c.ler(z.object({ ...base, data: c.data, hora: c.hora }), fd, ["servicoIds"]), tipo: "agendado" }
    : { ...c.ler(z.object(base), fd, ["servicoIds"]), tipo: "agora" };
  const o = await R.criarOrdem(n, u);
  redirect(`/painel/os/${o.id}`);
});

export const mudarStatus = acao(TODOS, async (fd, u) => {
  const d = c.ler(z.object({ id: c.id, de: c.status, para: c.status, motivo: c.texto(200) }), fd);
  const avisado = await R.mudarStatus(d.id, d.de, d.para, u, d.motivo);
  // Devolvido para o recado do pátio: a equipe precisa saber se o cliente ficou sabendo.
  if (avisado === "sem_contato") return "Cliente sem WhatsApp: avise pessoalmente.";
  if (avisado === "repetido") return "O cliente já tinha recebido este aviso.";
  if (avisado === "teste") return "WhatsApp em teste: o aviso só sai para o número de teste.";
  if (avisado !== "fila") return "";
  return provedor().nome === "simulado" ? "WhatsApp não conectado: o cliente não recebe o aviso." : "O cliente vai receber o aviso no WhatsApp.";
});

export const desfazerStatus = acao(TODOS, async (fd, u) => {
  const saiu = await R.desfazerStatus(c.id.parse(fd.get("id")), u);
  return saiu ? "Desfeito. O aviso ao cliente já tinha saído." : "Desfeito.";
});

export const alterarItens = acao(RECEPCAO, async (fd, u) => {
  const d = c.ler(z.object({ id: c.id, porte: c.porte, servicoIds: z.array(c.id).max(20) }), fd, ["servicoIds"]);
  await R.alterarItens(d.id, d.porte, d.servicoIds, u);
  return "Serviços atualizados.";
});

export const aplicarDesconto = acao(RECEPCAO, async (fd, u) => {
  const d = c.ler(z.object({ id: c.id, valor: c.dinheiro, motivo: c.texto(200) }), fd);
  await R.aplicarDesconto(d.id, d.valor, d.motivo, u);
});

export const receberPagamento = acao(RECEPCAO, async (fd, u) => {
  const d = c.ler(z.object({ id: c.id, valor: c.dinheiro, forma: c.forma }), fd);
  // Antes de lançar à mão, confere se o Pix já não foi confirmado sozinho. Fora do ar, segue o lançamento manual.
  if (await verificarPagamento(d.id).catch(() => false)) throw new ErroNegocio("Este atendimento já está pago.");
  await R.receberPagamento(d.id, d.forma, d.valor, u);
  return "Pagamento registrado.";
});

export const estornar = acao(DONO, async (fd, u) => {
  const d = c.ler(z.object({ lancamentoId: c.id, motivo: c.texto(200) }), fd);
  await estornarComDevolucao(d.lancamentoId, d.motivo, u);
  return "Estornado.";
});

export const remarcar = acao(RECEPCAO, async (fd, u) => {
  const d = c.ler(z.object({ id: c.id, data: c.data, hora: c.hora }), fd);
  await R.remarcar(d.id, d.data, d.hora, u);
  return "Remarcado.";
});

export const salvarVistoria = acao(TODOS, async (fd, u) => {
  const d = c.ler(z.object({ id: c.id, itens: z.array(z.string().max(60)).max(30), avarias: c.texto(1000) }), fd, ["itens"]);
  await R.salvarVistoria(d.id, { itens: d.itens, avarias: d.avarias, feitaPor: u.nome, feitaEm: new Date().toISOString() }, u);
  return "Vistoria salva.";
});

export const enviarFoto = acao(TODOS, async (fd, u) => {
  const d = c.ler(z.object({ id: c.id, tipo: z.enum(["entrada", "saida"]), foto: z.instanceof(File, { error: "Escolha uma foto." }) }), fd);
  const [o] = await db.select().from(ordens).where(eq(ordens.id, d.id));
  if (!o || ["cancelado", "faltou"].includes(o.status)) throw new ErroNegocio("Ordem indisponível.");
  const [{ n }] = await db.select({ n: count() }).from(fotos).where(eq(fotos.ordemId, d.id));
  if (n >= 30) throw new ErroNegocio("Limite de 30 fotos por ordem.");
  const arquivo = await salvarJpeg(Buffer.from(await d.foto.arrayBuffer()), String(d.id));
  await db.insert(fotos).values({ ordemId: d.id, tipo: d.tipo, arquivo, usuarioId: u.id });
  // Foto tirada depois do aviso (vistoria salva ou veículo pronto) também segue para o cliente.
  if (d.tipo === "entrada" ? o.vistoria : ["pronto", "entregue"].includes(o.status)) await R.enviarFotos(db, o, [d.tipo], true);
  return "Foto salva.";
});

export const enviarFotosCliente = acao(RECEPCAO, async (fd, u) => {
  const id = c.id.parse(fd.get("id"));
  const [o] = await db.select().from(ordens).where(eq(ordens.id, id));
  if (!o) throw new ErroNegocio("Ordem não encontrada.");
  const n = await R.enviarFotos(db, o, ["entrada", "saida"], false);
  if (!n) throw new ErroNegocio("Nenhuma foto nova para enviar, ou cliente sem WhatsApp.");
  await R.auditar(db, u, "fotos_enviadas", `OS ${id}`, { fotos: n });
  return `${n} ${n === 1 ? "foto" : "fotos"} na fila de envio.`;
});

export const gerarPix = acao(RECEPCAO, async (fd, u) => {
  const d = c.ler(z.object({ id: c.id, enviar: z.string().optional() }), fd);
  const r = await gerarCobranca(d.id, "painel", u, !!d.enviar);
  if (r.status === "criando") return `O Mercado Pago está demorando. O código aparece aqui${d.enviar ? " e vai para o cliente" : ""} sozinho.`;
  return d.enviar ? "Pix enviado ao cliente." : "Pix gerado.";
});

export const conferirPix = acao(RECEPCAO, async (fd) => {
  let pago: boolean;
  try { pago = await verificarPagamento(c.id.parse(fd.get("id"))); } catch (e) {
    if (e instanceof ErroNegocio) throw e;
    throw new ErroNegocio("O Mercado Pago não respondeu. Tente de novo em instantes.");
  }
  return pago ? "Pagamento confirmado." : "Ainda não consta pagamento.";
});

export const salvarCliente = acao(RECEPCAO, async (fd, u) => {
  const d = c.ler(z.object({ id: c.id, nome: c.obrigatorio("o nome", 80), telefone: c.telefoneOpcional, obs: c.texto(1000) }), fd);
  if (d.telefone) {
    const [outro] = await db.select({ nome: clientes.nome }).from(clientes).where(and(eq(clientes.telefone, d.telefone), ne(clientes.id, d.id)));
    if (outro) throw new ErroNegocio(`Este telefone já é de ${outro.nome}.`);
  }
  const [antes] = await db.select({ telefone: clientes.telefone }).from(clientes).where(eq(clientes.id, d.id));
  await db.update(clientes).set({ nome: d.nome, telefone: d.telefone, obs: d.obs }).where(eq(clientes.id, d.id));
  if (antes?.telefone && antes.telefone !== d.telefone) await encerrarSessoes(db, antes.telefone); // número antigo perde o acesso
  await R.auditar(db, u, "cliente_alterado", `Cliente ${d.id}`);
  return "Cliente salvo.";
});

export const salvarVeiculo = acao(RECEPCAO, async (fd) => {
  const d = c.ler(z.object({ id: c.id, modelo: c.texto(60), cor: c.texto(30), porte: c.porte }), fd);
  await db.update(veiculos).set(d).where(eq(veiculos.id, d.id));
  return "Veículo salvo.";
});

// ---------- Caixa e financeiro ----------

export const abrirCaixa = acao(RECEPCAO, async (fd, u) => {
  const d = c.ler(z.object({ inicial: c.dinheiro, obs: c.texto(500) }), fd);
  await R.abrirCaixa(d.inicial, d.obs, u);
  return "Caixa aberto.";
});

export const fecharCaixa = acao(RECEPCAO, async (fd, u) => {
  if (!String(fd.get("contado") ?? "").trim()) throw new ErroNegocio("Conte o dinheiro e informe o valor.");
  const d = c.ler(z.object({ contado: c.dinheiro, obs: c.texto(500) }), fd);
  const dif = await R.fecharCaixa(d.contado, d.obs, u);
  if (dif && u.papel !== "dono") return "Caixa fechado com diferença.";
  return dif === 0 ? "Caixa fechado sem diferença." : `Caixa fechado. ${dif > 0 ? "Sobra" : "Falta"} de ${reais(Math.abs(dif))}.`;
});

export const movimentarCaixa = acao(RECEPCAO, async (fd, u) => {
  const d = c.ler(z.object({ tipo: z.enum(["suprimento", "sangria"]), valor: c.dinheiro, descricao: c.texto() }), fd);
  await R.movimentar({ tipo: d.tipo, categoria: d.tipo === "sangria" ? "Sangria" : "Suprimento", descricao: d.descricao, valorCents: d.valor, forma: "dinheiro", data: dataLocal() }, u);
});

export const lancarDespesa = acao(RECEPCAO, async (fd, u) => {
  const d = c.ler(z.object({ valor: c.dinheiro, forma: c.forma, categoria: z.enum(CATEGORIAS_DESPESA as [string, ...string[]]), descricao: c.texto(), data: c.data }), fd);
  if (d.data > dataLocal()) throw new ErroNegocio("A data não pode ser futura.");
  await R.movimentar({ tipo: "despesa", categoria: d.categoria, descricao: d.descricao, valorCents: d.valor, forma: d.forma, data: d.data }, u);
  return "Despesa lançada.";
});

// ---------- WhatsApp ----------

const contatoForm = z.object({ contato: z.string().min(3).max(120) });

async function conversaDe(fd: FormData) {
  const { contato } = c.ler(contatoForm, fd);
  const [conv] = await db.select().from(conversas).where(eq(conversas.contato, contato));
  if (!conv) throw new ErroNegocio("Conversa não encontrada.");
  return contato;
}

export const responderConversa = acao(RECEPCAO, async (fd, u) => {
  const contato = await conversaDe(fd);
  const texto = c.obrigatorio("a mensagem", 2000).parse(fd.get("texto"));
  await enfileirar(db, { contato, texto, autor: "equipe" });
  await db.update(conversas).set({ aguardandoHumano: false, motivoHumano: "", responderEm: null, ultimaEm: new Date(), botPausadoAte: new Date(Date.now() + 12 * 3_600_000) })
    .where(eq(conversas.contato, contato));
  await R.auditar(db, u, "whatsapp_resposta", contato);
  return "Na fila de envio.";
});

export const encerrarConversa = acao(RECEPCAO, async (fd) => {
  const contato = await conversaDe(fd);
  await db.update(conversas).set({ aguardandoHumano: false, motivoHumano: "", botPausadoAte: null }).where(eq(conversas.contato, contato));
  return "Agente reativado.";
});

/** Só no modo simulado: faz o papel do cliente para testar sem WhatsApp. */
export const simularMensagem = acao(DONO, async (fd) => {
  if (provedor().nome !== "simulado") throw new ErroNegocio("Disponível só no modo simulado.");
  const d = c.ler(z.object({ contato: z.string().max(120), nome: c.texto(60), texto: c.obrigatorio("a mensagem", 2000) }), fd);
  if (d.contato !== "wa:SIMULADOR" && !telefoneBR(d.contato)) throw new ErroNegocio("Número inválido.");
  await receber({ id: `sim-${randomUUID()}`, telefone: telefoneBR(d.contato), waId: d.contato === "wa:SIMULADOR" ? "SIMULADOR" : null, nome: d.nome, texto: d.texto, minha: false });
});

/** Derruba o acesso do cliente ao site (celular perdido, número trocado). */
export const derrubarAcesso = acao(RECEPCAO, async (fd, u) => {
  const id = c.id.parse(fd.get("id"));
  const [cli] = await db.select({ telefone: clientes.telefone }).from(clientes).where(eq(clientes.id, id));
  const ocultas = await db.select({ contato: conversas.contato }).from(conversas).where(eq(conversas.clienteId, id));
  for (const contato of [cli?.telefone, ...ocultas.map((x) => x.contato)]) if (contato) await encerrarSessoes(db, contato);
  await R.auditar(db, u, "acesso_derrubado", `Cliente ${id}`);
  return "Acessos encerrados.";
});

export const reenviarMensagem = acao(RECEPCAO, async (fd) => {
  const d = c.ler(z.object({ id: c.id }), fd);
  await db.update(mensagens).set({ status: "fila", tentativas: 0, proximaEm: new Date(), criadoEm: new Date(), erro: "" })
    .where(and(eq(mensagens.id, d.id), inArray(mensagens.status, ["erro", "expirada"])));
  return "Na fila de envio.";
});

// ---------- Configurações ----------

export const salvarLoja = acao(DONO, async (fd, u) => {
  const taxa = z.string().default("0").transform((v, ctx) => {
    const n = Number((v || "0").replace(",", "."));
    if (!(n >= 0 && n <= 30)) { ctx.addIssue({ code: "custom", message: "Taxa inválida." }); return z.NEVER; }
    return Math.round(n * 100);
  });
  const caixaMarcada = z.string().optional().transform((v) => v === "on");
  const d = c.ler(z.object({
    nome: c.obrigatorio("o nome da loja", 60), telefone: c.texto(40), endereco: c.texto(200),
    telefoneDono: c.telefoneOpcional.transform((t) => t ?? ""),
    boxes: c.inteiro(1, 20, "Boxes"), intervaloMin: c.inteiro(5, 240, "Intervalo"), antecedenciaMin: c.inteiro(0, 2880, "Antecedência"),
    diasAgenda: c.inteiro(1, 90, "Dias de agenda"), lembreteHoras: c.inteiro(0, 48, "Lembrete"), descontoMaxPct: c.inteiro(0, 100, "Desconto máximo"),
    taxaDebito: taxa, taxaCredito: taxa, taxaPix: taxa, pixChave: c.texto(77), pixCidade: c.texto(40), botAtivo: caixaMarcada, formularioPublico: caixaMarcada,
    whatsappLoja: c.texto(40).refine((v) => !v || telefoneBR(v) !== null, "WhatsApp da loja inválido. Inclua o DDD."),
    agenteNome: c.obrigatorio("o nome do agente", 30), agenteInstrucoes: c.texto(2000),
  }), fd);
  const horarios: Horarios = [0, 1, 2, 3, 4, 5, 6].map((i) => {
    if (fd.get(`dia${i}`) !== "on") return null;
    const abre = c.hora.parse(fd.get(`abre${i}`)), fecha = c.hora.parse(fd.get(`fecha${i}`));
    if (abre >= fecha) throw new ErroNegocio("O fechamento precisa ser depois da abertura.");
    return { abre, fecha };
  });
  const avisos = Object.fromEntries(Object.keys(AVISOS).map((k) => [k, fd.get(`aviso_${k}`) === "on"]));
  await db.update(config).set({ ...d, horarios, avisos });
  await R.auditar(db, u, "config_alterada");
  return "Configurações salvas.";
});

// ---------- Base de conhecimento do agente ----------

export const salvarConhecimento = acao(RECEPCAO, async (fd, u) => {
  if (!fd.get("id")) fd.delete("id");
  const d = c.ler(z.object({ id: c.id.optional(), pergunta: c.obrigatorio("a pergunta", 300), resposta: c.obrigatorio("a resposta", 2000) }), fd);
  await K.salvarConhecimento(d);
  await R.auditar(db, u, "conhecimento_salvo", d.id ? `Conhecimento ${d.id}` : "", { pergunta: d.pergunta });
  return "Resposta salva. O agente já passa a usar.";
});

export const excluirConhecimento = acao(RECEPCAO, async (fd, u) => {
  const id = c.id.parse(fd.get("id"));
  await K.excluirConhecimento(id);
  await R.auditar(db, u, "conhecimento_excluido", `Conhecimento ${id}`);
  return "Removido.";
});

export const salvarServico = acao(DONO, async (fd, u) => {
  const d = c.ler(z.object({
    id: z.string().optional(), nome: c.obrigatorio("o nome do serviço", 60), descricao: c.texto(200), ordem: c.inteiro(0, 999, "Ordem"),
    adicional: z.string().optional(), online: z.string().optional(), ativo: z.string().optional(),
  }), fd);
  const precos = porteEnum.enumValues.flatMap((porte) => {
    const v = String(fd.get(`preco_${porte}`) ?? "").trim();
    if (!v) return [];
    return [{ porte, precoCents: c.dinheiro.parse(v), duracaoMin: c.inteiro(5, 720, "Duração").parse(fd.get(`dur_${porte}`)) }];
  });
  if (!precos.length) throw new ErroNegocio("Informe o preço de ao menos um porte.");
  const valores = { nome: d.nome, descricao: d.descricao, ordem: d.ordem, adicional: !!d.adicional, online: !!d.online, ativo: !!d.ativo };
  await db.transaction(async (tx) => {
    const servicoId = d.id ? Number(d.id) : (await tx.insert(servicos).values(valores).returning())[0].id;
    if (d.id) await tx.update(servicos).set(valores).where(eq(servicos.id, servicoId));
    await tx.delete(servicoPrecos).where(eq(servicoPrecos.servicoId, servicoId));
    await tx.insert(servicoPrecos).values(precos.map((p) => ({ ...p, servicoId })));
    await R.auditar(tx, u, "servico_salvo", d.nome, { precos });
  });
  return "Serviço salvo.";
});

export const criarUsuario = acao(DONO, async (fd, u) => {
  const d = c.ler(z.object({ nome: c.obrigatorio("o nome"), login, senha, papel: z.enum(papelEnum.enumValues) }), fd);
  const r = await db.insert(usuarios).values({ nome: d.nome, login: d.login, papel: d.papel, senhaHash: await gerarHash(d.senha) })
    .onConflictDoNothing().returning();
  if (!r.length) throw new ErroNegocio("Este usuário já existe.");
  await R.auditar(db, u, "usuario_criado", d.login, { papel: d.papel });
  return "Usuário criado.";
});

export const salvarUsuario = acao(DONO, async (fd, u) => {
  const d = c.ler(z.object({ id: c.id, papel: z.enum(papelEnum.enumValues), ativo: z.string().optional(), novaSenha: z.string().default("") }), fd);
  if (d.id === u.id && (!d.ativo || d.papel !== "dono")) throw new ErroNegocio("Você não pode remover o próprio acesso.");
  await db.update(usuarios).set({
    papel: d.papel, ativo: !!d.ativo, ...(d.novaSenha ? { senhaHash: await gerarHash(senha.parse(d.novaSenha)) } : {}),
  }).where(eq(usuarios.id, d.id));
  if (d.id !== u.id && (!d.ativo || d.novaSenha)) await db.delete(sessoes).where(eq(sessoes.usuarioId, d.id));
  await R.auditar(db, u, "usuario_alterado", `Usuário ${d.id}`, { papel: d.papel, ativo: !!d.ativo, senhaTrocada: !!d.novaSenha });
  return "Usuário salvo.";
});

export const salvarBloqueio = acao(RECEPCAO, async (fd, u) => {
  const d = c.ler(z.object({ data: c.data, motivo: c.obrigatorio("o motivo", 60) }), fd);
  await db.insert(bloqueios).values(d).onConflictDoUpdate({ target: bloqueios.data, set: { motivo: d.motivo } });
  await R.auditar(db, u, "dia_fechado", d.data, { motivo: d.motivo });
  return "Dia fechado para novos agendamentos.";
});

export const removerBloqueio = acao(RECEPCAO, async (fd, u) => {
  const d = c.ler(z.object({ data: c.data }), fd);
  await db.delete(bloqueios).where(eq(bloqueios.data, d.data));
  await R.auditar(db, u, "dia_reaberto", d.data);
  return "Dia reaberto.";
});
