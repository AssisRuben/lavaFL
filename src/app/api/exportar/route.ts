import { and, asc, eq, gte, isNull, lt } from "drizzle-orm";
import type { NextRequest } from "next/server";
import { db, lancamentos, usuarios } from "@/db";
import { usuarioAtual } from "@/lib/auth";
import { limitesMes } from "@/lib/tempo";
import { FORMAS } from "@/lib/util";

// Aspas e prefixo evitam que o Excel interprete texto digitado como fórmula.
const texto = (s: string) => `"${(/^[=+\-@\t\r]/.test(s) ? "'" + s : s).replaceAll('"', '""')}"`;
const valor = (c: number) => (c / 100).toFixed(2).replace(".", ",");

export async function GET(req: NextRequest) {
  const u = await usuarioAtual();
  if (u?.papel !== "dono") return new Response("Não autorizado", { status: 401 });
  const mes = req.nextUrl.searchParams.get("mes") ?? "";
  if (!/^20\d{2}-(0[1-9]|1[0-2])$/.test(mes)) return new Response("Mês inválido", { status: 400 });
  const [ini, fim] = limitesMes(mes);
  const linhas = await db.select({ l: lancamentos, quem: usuarios.nome }).from(lancamentos).leftJoin(usuarios, eq(usuarios.id, lancamentos.usuarioId))
    .where(and(gte(lancamentos.data, ini), lt(lancamentos.data, fim), isNull(lancamentos.estornadoEm))).orderBy(asc(lancamentos.data), asc(lancamentos.id));
  const csv = [
    "Data;Tipo;Categoria;Descrição;Forma;Valor;Taxa;OS;Registrado por",
    ...linhas.map(({ l, quem }) => [
      l.data.split("-").reverse().join("/"), l.tipo, texto(l.categoria), texto(l.descricao), FORMAS[l.forma],
      (l.tipo === "despesa" || l.tipo === "sangria" ? "-" : "") + valor(l.valorCents), valor(l.taxaCents), l.ordemId ?? "", texto(quem ?? "Automático"),
    ].join(";")),
  ].join("\r\n");
  return new Response("﻿" + csv, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="financeiro-${mes}.csv"` } });
}
