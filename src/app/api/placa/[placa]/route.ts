import { and, count, eq } from "drizzle-orm";
import { clientes, db, ordens, veiculos } from "@/db";
import { usuarioAtual } from "@/lib/auth";
import { placaBR } from "@/lib/util";

export async function GET(_: Request, { params }: RouteContext<"/api/placa/[placa]">) {
  const u = await usuarioAtual();
  if (!u || u.papel === "lavador") return Response.json({ erro: "Não autorizado" }, { status: 401 });
  const placa = placaBR((await params).placa);
  if (!placa) return Response.json({ erro: "Placa inválida" }, { status: 400 });
  const [l] = await db.select({ veiculo: veiculos, cliente: clientes }).from(veiculos).leftJoin(clientes, eq(clientes.id, veiculos.clienteId)).where(eq(veiculos.placa, placa));
  if (!l) return Response.json({ veiculo: null });
  const [{ n }] = await db.select({ n: count() }).from(ordens).where(and(eq(ordens.veiculoId, l.veiculo.id), eq(ordens.status, "entregue")));
  return Response.json({ ...l, visitas: n }, { headers: { "Cache-Control": "no-store" } });
}
