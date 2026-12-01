import "server-only";
import { and, eq, gt, lt } from "drizzle-orm";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { createHash, randomBytes } from "node:crypto";
import { db, sessoes, usuarios, type Papel } from "@/db";

const COOKIE = "lavafl_sessao";
const DIAS = 30;

export type Usuario = { id: number; nome: string; papel: Papel };

const hashToken = (t: string) => createHash("sha256").update(t).digest("hex");

export async function iniciarSessao(usuarioId: number) {
  const token = randomBytes(32).toString("base64url");
  const expiraEm = new Date(Date.now() + DIAS * 86_400_000);
  await db.delete(sessoes).where(lt(sessoes.expiraEm, new Date()));
  await db.insert(sessoes).values({ tokenHash: hashToken(token), usuarioId, expiraEm });
  (await cookies()).set(COOKIE, token, {
    httpOnly: true, sameSite: "lax", path: "/", expires: expiraEm,
    secure: (process.env.APP_URL ?? "").startsWith("https://"),
  });
}

export async function encerrarSessao() {
  const c = await cookies();
  const token = c.get(COOKIE)?.value;
  if (token) await db.delete(sessoes).where(eq(sessoes.tokenHash, hashToken(token)));
  c.delete(COOKIE);
}

export const usuarioAtual = cache(async (): Promise<Usuario | null> => {
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token) return null;
  const [u] = await db.select({ id: usuarios.id, nome: usuarios.nome, papel: usuarios.papel })
    .from(sessoes).innerJoin(usuarios, eq(usuarios.id, sessoes.usuarioId))
    .where(and(eq(sessoes.tokenHash, hashToken(token)), gt(sessoes.expiraEm, new Date()), eq(usuarios.ativo, true)));
  return u ?? null;
});

/** Para páginas: exige login e, se informado, um dos papéis. */
export async function exigir(...papeis: Papel[]): Promise<Usuario> {
  const u = await usuarioAtual();
  if (!u) redirect("/entrar");
  if (papeis.length && !papeis.includes(u.papel)) redirect("/painel");
  return u;
}

/** IP visto pelo proxy (último valor, que o Caddy acrescenta e o visitante não controla). */
export async function ipCliente() {
  return (await headers()).get("x-forwarded-for")?.split(",").pop()?.trim() || "local";
}
