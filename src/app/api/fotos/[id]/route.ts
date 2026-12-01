import { and, eq } from "drizzle-orm";
import type { NextRequest } from "next/server";
import { db, fotos, ordens } from "@/db";
import { respostaImagem } from "@/lib/arquivos";
import { usuarioAtual } from "@/lib/auth";

/** Equipe vê todas; o cliente vê as do atendimento cujo link (token) ele tem. */
export async function GET(req: NextRequest, { params }: RouteContext<"/api/fotos/[id]">) {
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id < 1 || id > 2147483647) return new Response("Não encontrada", { status: 404 });
  const token = req.nextUrl.searchParams.get("o");
  if (token) {
    if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(token)) return new Response("Não encontrada", { status: 404 });
    const [f] = await db.select({ arquivo: fotos.arquivo }).from(fotos).innerJoin(ordens, eq(ordens.id, fotos.ordemId)).where(and(eq(fotos.id, id), eq(ordens.token, token)));
    return respostaImagem(f?.arquivo);
  }
  if (!(await usuarioAtual())) return new Response("Não autorizado", { status: 401 });
  const [f] = await db.select({ arquivo: fotos.arquivo }).from(fotos).where(eq(fotos.id, id));
  return respostaImagem(f?.arquivo);
}
