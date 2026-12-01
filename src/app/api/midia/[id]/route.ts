import { eq } from "drizzle-orm";
import { db, mensagens } from "@/db";
import { respostaImagem } from "@/lib/arquivos";
import { usuarioAtual } from "@/lib/auth";

export async function GET(_: Request, { params }: RouteContext<"/api/midia/[id]">) {
  const u = await usuarioAtual();
  if (!u || u.papel === "lavador") return new Response("Não autorizado", { status: 401 });
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id < 1 || id > 2147483647) return new Response("Não encontrada", { status: 404 });
  const [m] = await db.select({ midia: mensagens.midia }).from(mensagens).where(eq(mensagens.id, id));
  return respostaImagem(m?.midia);
}
