import type { Metadata } from "next";
import Link from "next/link";
import { desc, ilike, or, sql } from "drizzle-orm";
import { Vazio } from "@/componentes/basicos";
import { clientes, db } from "@/db";
import { exigir } from "@/lib/auth";
import { dataCurta, dataLocal } from "@/lib/tempo";
import { formataTelefone, reais } from "@/lib/util";

export const metadata: Metadata = { title: "Clientes" };

export default async function Clientes({ searchParams }: PageProps<"/painel/clientes">) {
  await exigir("dono", "caixa");
  const { q } = await searchParams;
  const busca = typeof q === "string" ? q.trim().slice(0, 60) : "";
  const curinga = (s: string) => `%${s.replace(/[\\%_]/g, "\\$&")}%`;
  const digitos = busca.replace(/\D/g, "");
  const placa = busca.toUpperCase().replace(/[^A-Z0-9]/g, "");
  const linhas = await db.select({
    c: clientes,
    placas: sql<string | null>`(select string_agg(v.placa, ', ') from veiculos v where v.cliente_id = "clientes"."id")`,
    visitas: sql<number>`(select count(*)::int from ordens o where o.cliente_id = "clientes"."id" and o.status = 'entregue')`,
    gasto: sql<number>`(select coalesce(sum(o.total_cents), 0)::int from ordens o where o.cliente_id = "clientes"."id" and o.status = 'entregue')`,
    ultima: sql<string | null>`(select max(o.entregue_em) from ordens o where o.cliente_id = "clientes"."id")`,
  }).from(clientes).where(busca ? or(
    ilike(clientes.nome, curinga(busca)),
    digitos.length >= 4 ? ilike(clientes.telefone, curinga(digitos)) : undefined,
    placa.length >= 3 ? sql`exists (select 1 from veiculos v where v.cliente_id = "clientes"."id" and v.placa like ${curinga(placa)})` : undefined,
  ) : undefined).orderBy(desc(clientes.id)).limit(100);
  return (
    <div className="space-y-4">
      <h1>Clientes</h1>
      <form className="flex gap-2"><input type="search" name="q" defaultValue={busca} className="entrada" placeholder="Nome, telefone ou placa" aria-label="Buscar cliente" /><button className="btn btn-leve">Buscar</button></form>
      <div className="cartao overflow-x-auto">
        {!linhas.length ? <Vazio>{busca ? "Ninguém encontrado." : "Os clientes aparecem aqui a partir do primeiro atendimento."}</Vazio> : (
          <table className="w-full min-w-[40rem]">
            <thead><tr><th>Nome</th><th>Telefone</th><th>Placas</th><th className="num">Visitas</th><th className="num">Total gasto</th><th>Última visita</th></tr></thead>
            <tbody>{linhas.map((l) => (
              <tr key={l.c.id}>
                <td><Link href={`/painel/clientes/${l.c.id}`} className="font-semibold text-vermelho underline">{l.c.nome}</Link></td>
                <td className="whitespace-nowrap">{formataTelefone(l.c.telefone)}</td><td>{l.placas}</td>
                <td className="num">{l.visitas}</td><td className="num">{reais(l.gasto)}</td>
                <td>{l.ultima && dataCurta(dataLocal(new Date(l.ultima)))}</td>
              </tr>
            ))}</tbody>
          </table>
        )}
      </div>
      {linhas.length === 100 && <p className="text-sm text-suave">Mostrando 100. Use a busca para refinar.</p>}
    </div>
  );
}
