import "server-only";
import { refresh } from "next/cache";
import { ZodError } from "zod";
import type { Papel } from "@/db";
import { usuarioAtual, type Usuario } from "./auth";
import { ErroNegocio } from "./util";

export type Estado = { erro?: string; ok?: string } | null;

export async function executar(fn: () => Promise<string | void>): Promise<Estado> {
  try {
    const ok = await fn();
    refresh();
    return { ok: ok ?? "Pronto." };
  } catch (e) {
    if (e instanceof ErroNegocio) return { erro: e.message };
    if (e instanceof ZodError) return { erro: e.issues[0]?.message ?? "Confira os dados." };
    throw e; // inclui os redirecionamentos do Next
  }
}

/** Ação da equipe: confere login e papel a cada chamada, pois a tela não é barreira de segurança. */
export function acao(papeis: Papel[], fn: (fd: FormData, u: Usuario) => Promise<string | void>) {
  return async (_: Estado, fd: FormData): Promise<Estado> => {
    const u = await usuarioAtual();
    if (!u) return { erro: "Sua sessão expirou. Entre de novo." };
    if (!papeis.includes(u.papel)) return { erro: "Você não tem permissão para isso." };
    return executar(() => fn(fd, u));
  };
}

export function acaoPublica(fn: (fd: FormData) => Promise<string | void>) {
  return async (_: Estado, fd: FormData): Promise<Estado> => executar(() => fn(fd));
}
