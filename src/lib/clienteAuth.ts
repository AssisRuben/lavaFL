import "server-only";
import { eq } from "drizzle-orm";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { conversas, db, type Tx } from "@/db";
import type { Estado } from "./acao";
import { executar } from "./acao";
import { clienteDoContato, contatoDaSessao, ehTelefone } from "./contatos";
import { ErroNegocio } from "./util";

const COOKIE = "lavafl_cliente";

export type Cliente = NonNullable<Awaited<ReturnType<typeof clienteDoContato>>>;

export async function gravarSessaoCliente(sessao: string, expiraEm: Date) {
  (await cookies()).set(COOKIE, sessao, {
    httpOnly: true, sameSite: "lax", path: "/", expires: expiraEm, secure: (process.env.APP_URL ?? "").startsWith("https://"),
  });
}

export async function apagarSessaoCliente() {
  (await cookies()).delete(COOKIE);
}

/** Quem está no site do cliente: o contato confirmado e, se já houver, o cadastro. */
export const visitante = cache(async () => {
  const sessao = (await cookies()).get(COOKIE)?.value;
  const contato = sessao ? await contatoDaSessao(sessao) : null;
  if (!contato) return null;
  const [cliente, [conv]] = await Promise.all([clienteDoContato(db as Tx, contato), db.select({ nome: conversas.nome }).from(conversas).where(eq(conversas.contato, contato))]);
  return { contato, telefone: ehTelefone(contato) ? contato : null, cliente, nomePerfil: conv?.nome ?? "" };
});

export async function exigirCliente() {
  const v = await visitante();
  if (!v) redirect("/acesso");
  if (!v.cliente) redirect("/minha/cadastro");
  return { contato: v.contato, cliente: v.cliente };
}

/** Ação do cliente já cadastrado; confere a sessão a cada chamada. */
export function acaoCliente(fn: (fd: FormData, c: Cliente, contato: string) => Promise<string | void>) {
  return async (_: Estado, fd: FormData): Promise<Estado> => executar(async () => {
    const v = await visitante();
    if (!v?.cliente) throw new ErroNegocio("Seu acesso expirou. Peça um novo link no WhatsApp.");
    return fn(fd, v.cliente, v.contato);
  });
}
