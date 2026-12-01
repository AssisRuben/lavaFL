"use server";

import { eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import { z } from "zod";
import { clientes, db } from "@/db";
import { acaoPublica } from "@/lib/acao";
import { adicionarVeiculo, cadastrarPeloWhatsapp, ordemDoCliente, veiculosDo } from "@/lib/atendimentos";
import { ipCliente } from "@/lib/auth";
import * as c from "@/lib/campos";
import { acaoCliente, apagarSessaoCliente, gravarSessaoCliente, visitante } from "@/lib/clienteAuth";
import { encerrarSessoes, usarAcesso } from "@/lib/contatos";
import { permitido } from "@/lib/limite";
import * as R from "@/lib/ordens";
import { ErroNegocio } from "@/lib/util";

/** Só o toque em "Continuar" gasta o link: prévias e antivírus abrem endereços sozinhos. */
export const continuar = acaoPublica(async (fd) => {
  if (!permitido(`acesso:${await ipCliente()}`, 20, 15 * 60_000)) throw new ErroNegocio("Muitas tentativas. Aguarde alguns minutos.");
  const r = await usarAcesso(z.string().regex(/^[\w-]{20,80}$/).parse(fd.get("token")));
  if (!r) throw new ErroNegocio("Este link já foi usado ou venceu. Peça outro no WhatsApp.");
  await gravarSessaoCliente(r.sessao, r.expiraEm);
  redirect("/minha");
});

const veiculo = { placa: c.placa, porte: c.porte, modelo: c.texto(60), cor: c.texto(30) };

export const cadastrar = acaoPublica(async (fd) => {
  const v = await visitante();
  if (!v) throw new ErroNegocio("Seu acesso expirou. Peça um novo link no WhatsApp.");
  if (v.cliente) redirect("/minha");
  const d = c.ler(z.object({ ...veiculo, nome: c.obrigatorio("seu nome", 80), telefone: c.telefoneOpcional, promo: z.string().optional() }), fd);
  await cadastrarPeloWhatsapp(v.contato, v.telefone, { ...d, telefoneInformado: d.telefone ?? "", aceitaPromo: !!d.promo });
  redirect("/minha");
});

export const novoVeiculo = acaoCliente(async (fd, cli) => {
  if (!permitido(`placa:c${cli.id}`, 5, 24 * 3_600_000)) throw new ErroNegocio("Muitos veículos novos hoje. Fale com a equipe.");
  const ok = await adicionarVeiculo(db, cli.id, c.ler(z.object(veiculo), fd));
  if (!ok) throw new ErroNegocio("Esta placa está em outro cadastro. Você pode agendar com ela; para passar ao seu nome, fale com a equipe.");
  return "Veículo adicionado.";
});

export const agendar = acaoCliente(async (fd, cli) => {
  const d = c.ler(z.object({
    ...veiculo, servicoIds: z.array(c.id).min(1, "Escolha ao menos um serviço.").max(20), obs: c.texto(500), data: c.data, hora: c.hora,
  }), fd, ["servicoIds"]);
  if (!(await veiculosDo(db, cli.id)).some((v) => v.placa === d.placa)) await adicionarVeiculo(db, cli.id, d);
  const o = await R.criarOrdem({ ...d, tipo: "agendado", nome: cli.nome, telefone: cli.telefone, clienteId: cli.id, verificado: "site" }, null);
  redirect(`/o/${o.token}`);
});

const minha = async (fd: FormData, clienteId: number) => {
  const o = await ordemDoCliente(db, clienteId, c.id.parse(fd.get("id")));
  if (!o) throw new ErroNegocio("Atendimento não encontrado.");
  return o;
};

export const remarcarMinha = acaoCliente(async (fd, cli) => {
  const o = await minha(fd, cli.id);
  const d = c.ler(z.object({ data: c.data, hora: c.hora }), fd);
  await R.remarcar(o.id, d.data, d.hora, null);
  return "Horário alterado.";
});

export const preferencias = acaoCliente(async (fd, cli) => {
  const aceita = fd.get("promo") === "on";
  const nome = c.obrigatorio("seu nome", 80).parse(fd.get("nome"));
  await db.update(clientes).set({ nome, aceitaPromo: aceita, ...(aceita !== cli.aceitaPromo ? { aceitaPromoEm: aceita ? new Date() : null } : {}) }).where(eq(clientes.id, cli.id));
  return "Salvo.";
});

export const sairDeTudo = acaoCliente(async (_, __, contato) => {
  await encerrarSessoes(db, contato);
  await apagarSessaoCliente();
  redirect("/acesso");
});
