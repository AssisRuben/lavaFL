import "server-only";
import { gte } from "drizzle-orm";
import { bloqueios, db } from "@/db";
import { lerConfig } from "./ordens";
import { dataCurta, dataLocal, diaSemana, somaDias } from "./tempo";

export { resumoItens, somaPaga } from "./atendimentos";
export { servicosOpcoes } from "./servicos";

/** Dias em que a loja abre, a partir de hoje. */
export async function diasAbertos(quantos?: number) {
  const cfg = await lerConfig();
  const hoje = dataLocal();
  const fechados = new Set((await db.select().from(bloqueios).where(gte(bloqueios.data, hoje))).map((b) => b.data));
  return Array.from({ length: (quantos ?? cfg.diasAgenda) + 1 }, (_, i) => somaDias(hoje, i))
    .filter((d) => cfg.horarios[diaSemana(d)] && !fechados.has(d))
    .map((data) => ({ data, rotulo: data === hoje ? "Hoje" : dataCurta(data) }));
}
