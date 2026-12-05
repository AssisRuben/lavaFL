import type { NextRequest } from "next/server";
import { desc, eq, like, sql } from "drizzle-orm";
import { clientes, db, veiculos } from "@/db";
import { usuarioAtual } from "@/lib/auth";

// Sugestões do "Novo carro": cadastros que batem com o começo da placa ou com um pedaço do nome.

const COM = "áàâãäéèêëíìîïóòôõöúùûüç";
const SEM = "aaaaaeeeeiiiiooooouuuuc";
const semAcento = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
const escapar = (s: string) => s.replace(/[\\%_]/g, "\\$&");
const nomeSemAcento = sql`translate(lower(${clientes.nome}), ${COM}, ${SEM})`;

export type Sugestao = {
  placa: string | null; modelo: string; cor: string; porte: string | null;
  cliente: { id: number; nome: string; telefone: string | null } | null;
};

export async function GET(req: NextRequest) {
  const u = await usuarioAtual();
  if (!u || u.papel === "lavador") return Response.json({ erro: "Não autorizado" }, { status: 401 });
  const q = (req.nextUrl.searchParams.get("q") ?? "").trim().slice(0, 60);
  const porPlaca = req.nextUrl.searchParams.get("tipo") === "placa";
  const campos = {
    placa: veiculos.placa, modelo: veiculos.modelo, cor: veiculos.cor, porte: veiculos.porte,
    clienteId: clientes.id, nome: clientes.nome, telefone: clientes.telefone,
  };
  let linhas: { placa: string | null; modelo: string | null; cor: string | null; porte: string | null; clienteId: number | null; nome: string | null; telefone: string | null }[] = [];

  if (porPlaca) {
    const p = q.toUpperCase().replace(/[^A-Z0-9]/g, "");
    if (p.length >= 2) linhas = await db.select(campos).from(veiculos).leftJoin(clientes, eq(clientes.id, veiculos.clienteId))
      .where(like(veiculos.placa, `${escapar(p)}%`)).orderBy(desc(veiculos.id)).limit(6);
  } else {
    const n = semAcento(q);
    // Quem começa com o que foi digitado vem antes de quem só contém.
    if (n.length >= 2) linhas = await db.select(campos).from(clientes).leftJoin(veiculos, eq(veiculos.clienteId, clientes.id))
      .where(sql`${nomeSemAcento} like ${`%${escapar(n)}%`}`)
      .orderBy(sql`${nomeSemAcento} like ${`${escapar(n)}%`} desc`, desc(clientes.id), desc(veiculos.id)).limit(8);
  }

  const itens: Sugestao[] = linhas.map((l) => ({
    placa: l.placa, modelo: l.modelo ?? "", cor: l.cor ?? "", porte: l.porte,
    cliente: l.clienteId ? { id: l.clienteId, nome: l.nome!, telefone: l.telefone } : null,
  }));
  return Response.json({ itens }, { headers: { "Cache-Control": "no-store" } });
}
