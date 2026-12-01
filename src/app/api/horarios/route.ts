import { eq } from "drizzle-orm";
import type { NextRequest } from "next/server";
import { z } from "zod";
import { db, ordens, porteEnum } from "@/db";
import { usuarioAtual } from "@/lib/auth";
import { visitante } from "@/lib/clienteAuth";
import { horariosDoDia, itensPara } from "@/lib/ordens";
import { ehData } from "@/lib/tempo";
import { ErroNegocio } from "@/lib/util";

const esquema = z.object({
  data: z.string().refine(ehData),
  porte: z.enum(porteEnum.enumValues).optional(),
  servicos: z.string().regex(/^\d{1,9}(,\d{1,9}){0,19}$/).optional(),
  ordem: z.coerce.number().int().positive().max(2147483647).optional(),
});

export async function GET(req: NextRequest) {
  const r = esquema.safeParse(Object.fromEntries(req.nextUrl.searchParams));
  if (!r.success) return Response.json({ erro: "Dados inválidos" }, { status: 400 });
  const u = await usuarioAtual();
  const publico = !u || u.papel === "lavador";
  try {
    let duracao: number;
    if (r.data.ordem) {
      const [o] = await db.select({ d: ordens.duracaoMin, clienteId: ordens.clienteId }).from(ordens).where(eq(ordens.id, r.data.ordem));
      if (publico && (!o || (await visitante())?.cliente?.id !== o.clienteId)) return Response.json({ erro: "Não autorizado" }, { status: 401 });
      if (!o) return Response.json({ erro: "Não encontrada" }, { status: 404 });
      duracao = o.d;
    } else {
      if (!r.data.porte || !r.data.servicos) return Response.json({ erro: "Dados inválidos" }, { status: 400 });
      // Adicional sozinho ainda não define a duração no site, mas pode ser consultado.
      duracao = (await itensPara(db, r.data.porte, r.data.servicos.split(",").map(Number))).reduce((s, i) => s + i.duracaoMin, 0);
    }
    return Response.json({ horarios: await horariosDoDia(db, r.data.data, duracao, { publico }) }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    if (e instanceof ErroNegocio) return Response.json({ erro: e.message }, { status: 400 });
    throw e;
  }
}
