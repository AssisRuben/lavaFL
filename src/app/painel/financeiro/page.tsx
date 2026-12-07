import type { Metadata } from "next";
import Link from "next/link";
import { and, asc, desc, eq, gte, inArray, isNull, lt, sql } from "drizzle-orm";
import { estornar } from "@/app/acoes";
import { AcaoForm } from "@/componentes/AcaoForm";
import { Numero, Placa, Vazio } from "@/componentes/basicos";
import { caixas, clientes, db, lancamentos, ordemItens, ordens, usuarios, veiculos } from "@/db";
import { exigir } from "@/lib/auth";
import { somaPaga } from "@/lib/consultas";
import { dataLocal, dataCurta, instante, limitesMes } from "@/lib/tempo";
import { FORMAS, reais } from "@/lib/util";

export const metadata: Metadata = { title: "Financeiro" };

const TIPOS = { receita: "Receita", despesa: "Despesa", suprimento: "Suprimento", sangria: "Sangria" };
const POR_TELA = 50;
const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];

export default async function Financeiro({ searchParams }: PageProps<"/painel/financeiro">) {
  await exigir("dono");
  const { mes: q, todos: t } = await searchParams;
  const todos = t === "1";
  const mes = typeof q === "string" && /^20\d{2}-(0[1-9]|1[0-2])$/.test(q) ? q : dataLocal().slice(0, 7);
  const [ini, fim] = limitesMes(mes);
  const [tIni, tFim] = [instante(ini, "00:00"), instante(fim, "00:00")];
  const anterior = new Date(Date.parse(ini + "T12:00:00Z") - 86_400_000 * 2).toISOString().slice(0, 7);

  const [lancs, porServico, [ind], receber, [caixa], lista] = await Promise.all([
    db.select().from(lancamentos).where(and(gte(lancamentos.data, ini), lt(lancamentos.data, fim), isNull(lancamentos.estornadoEm), inArray(lancamentos.tipo, ["receita", "despesa"]))),
    db.select({ nome: ordemItens.descricao, n: sql<number>`count(*)::int`, v: sql<number>`sum(${ordemItens.precoCents})::int` }).from(ordemItens)
      .innerJoin(ordens, eq(ordens.id, ordemItens.ordemId)).where(and(eq(ordens.status, "entregue"), gte(ordens.entregueEm, tIni), lt(ordens.entregueEm, tFim)))
      .groupBy(ordemItens.descricao).orderBy(sql`3 desc`),
    db.select({
      entregues: sql<number>`count(*) filter (where ${ordens.status} = 'entregue')::int`,
      vendido: sql<number>`coalesce(sum(${ordens.totalCents}) filter (where ${ordens.status} = 'entregue'), 0)::int`,
      descontos: sql<number>`coalesce(sum(${ordens.descontoCents}) filter (where ${ordens.status} = 'entregue'), 0)::int`,
      faltas: sql<number>`count(*) filter (where ${ordens.status} = 'faltou')::int`,
      nota: sql<number | null>`avg(${ordens.nota})::float`,
    }).from(ordens).where(and(gte(ordens.inicioPrevisto, tIni), lt(ordens.inicioPrevisto, tFim))),
    db.select({ id: ordens.id, total: ordens.totalCents, pago: somaPaga, em: ordens.entregueEm, nome: clientes.nome, placa: veiculos.placa }).from(ordens)
      .innerJoin(clientes, eq(clientes.id, ordens.clienteId)).innerJoin(veiculos, eq(veiculos.id, ordens.veiculoId))
      .where(and(eq(ordens.status, "entregue"), sql`${somaPaga} < ${ordens.totalCents}`)).orderBy(asc(ordens.entregueEm)),
    db.select({
      falta: sql<number>`coalesce(sum(${caixas.esperadoCents} - ${caixas.contadoCents}) filter (where ${caixas.contadoCents} < ${caixas.esperadoCents}), 0)::int`,
      sobra: sql<number>`coalesce(sum(${caixas.contadoCents} - ${caixas.esperadoCents}) filter (where ${caixas.contadoCents} > ${caixas.esperadoCents}), 0)::int`,
    }).from(caixas).where(and(gte(caixas.fechadoEm, tIni), lt(caixas.fechadoEm, tFim))),
    db.select({ l: lancamentos, quem: usuarios.nome, caixaFechado: sql<boolean>`${caixas.fechadoEm} is not null` }).from(lancamentos)
      .leftJoin(usuarios, eq(usuarios.id, lancamentos.usuarioId)).leftJoin(caixas, eq(caixas.id, lancamentos.caixaId))
      .where(and(gte(lancamentos.data, ini), lt(lancamentos.data, fim))).orderBy(desc(lancamentos.data), desc(lancamentos.id)).limit(todos ? 5000 : POR_TELA + 1),
  ]);

  const soma = (xs: typeof lancs) => xs.reduce((s, l) => s + l.valorCents, 0);
  const receitas = lancs.filter((l) => l.tipo === "receita"), despesas = lancs.filter((l) => l.tipo === "despesa");
  const difCaixa = caixa.sobra - caixa.falta;
  const taxas = receitas.reduce((s, l) => s + l.taxaCents, 0);
  const agrupar = (xs: typeof lancs, f: (l: (typeof lancs)[number]) => string) =>
    [...xs.reduce((m, l) => m.set(f(l), (m.get(f(l)) ?? 0) + l.valorCents), new Map<string, number>())].sort((a, b) => b[1] - a[1]);
  const dias = [...new Set(lancs.map((l) => l.data))].sort();

  const Tabela = ({ titulo, linhas }: { titulo: string; linhas: [string, number][] }) => (
    <section className="cartao">
      <h2>{titulo}</h2>
      {!linhas.length ? <Vazio>Sem registros.</Vazio> : <table className="mt-2 w-full"><tbody>{linhas.map(([n, v]) => <tr key={n} className="first:border-0"><td>{n}</td><td className="num">{reais(v)}</td></tr>)}</tbody></table>}
    </section>
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="mr-auto">{MESES[Number(mes.slice(5)) - 1]} de {mes.slice(0, 4)}</h1>
        <Link href={`?mes=${anterior}`} className="btn btn-leve btn-p">Mês anterior</Link>
        {mes < dataLocal().slice(0, 7) && <Link href={`?mes=${fim.slice(0, 7)}`} className="btn btn-leve btn-p">Próximo mês</Link>}
        <a href={`/api/exportar?mes=${mes}`} className="btn btn-leve btn-p">Baixar planilha (CSV)</a>
      </div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <Numero rotulo="Recebido" valor={reais(soma(receitas))} detalhe={taxas ? `${reais(taxas)} em taxas` : undefined} />
        <Numero rotulo="Despesas" valor={reais(soma(despesas))} />
        <Numero rotulo="Diferença de caixa" valor={reais(difCaixa)} detalhe={[caixa.falta && `Faltou ${reais(caixa.falta)}`, caixa.sobra && `Sobrou ${reais(caixa.sobra)}`].filter(Boolean).join(", ") || "Nenhuma nos fechamentos"} />
        <Numero rotulo="Resultado" valor={reais(soma(receitas) - taxas - soma(despesas) + difCaixa)} detalhe="Recebido menos taxas e despesas, com a diferença de caixa" />
        <Numero rotulo="Carros entregues" valor={String(ind.entregues)} detalhe={ind.entregues ? `Média de ${reais(Math.round(ind.vendido / ind.entregues))} por carro` : undefined} />
      </div>
      <p className="text-suave">
        Descontos: {reais(ind.descontos)}. Faltas: {ind.faltas}.{ind.nota !== null && ` Avaliação média: ${ind.nota.toFixed(1).replace(".", ",")} de 5.`}
      </p>
      {receber.length > 0 && (
        <section className="cartao overflow-x-auto">
          <h2>A receber: {reais(receber.reduce((s, r) => s + r.total - r.pago, 0))}</h2>
          <table className="mt-2 w-full"><tbody>{receber.map((r) => (
            <tr key={r.id} className="first:border-0"><td><Link href={`/painel/os/${r.id}`}><Placa v={r.placa} /></Link></td><td>{r.nome}</td><td>{r.em && dataCurta(dataLocal(r.em))}</td><td className="num font-semibold">{reais(r.total - r.pago)}</td></tr>
          ))}</tbody></table>
        </section>
      )}
      <div className="grid items-start gap-4 md:grid-cols-2 xl:grid-cols-4">
        <Tabela titulo="Por serviço (entregues)" linhas={porServico.map((s) => [`${s.nome} (${s.n})`, s.v])} />
        <Tabela titulo="Por forma de pagamento" linhas={agrupar(receitas, (l) => FORMAS[l.forma])} />
        <Tabela titulo="Despesas por categoria" linhas={agrupar(despesas, (l) => l.categoria)} />
        <section className="cartao">
          <h2>Por dia</h2>
          {!dias.length ? <Vazio>Sem registros.</Vazio> : (
            <table className="mt-2 w-full"><thead><tr><th>Dia</th><th className="num">Entrou</th><th className="num">Saiu</th></tr></thead><tbody>
              {dias.map((d) => <tr key={d}><td>{dataCurta(d)}</td><td className="num">{reais(soma(receitas.filter((l) => l.data === d)))}</td><td className="num">{reais(soma(despesas.filter((l) => l.data === d)))}</td></tr>)}
            </tbody></table>
          )}
        </section>
      </div>
      <section className="cartao overflow-x-auto">
        <h2>Lançamentos</h2>
        {!lista.length ? <Vazio>Sem registros.</Vazio> : (
          <table className="mt-2 w-full min-w-[44rem]">
            <thead><tr><th>Dia</th><th>Tipo</th><th>Descrição</th><th>Forma</th><th>Quem</th><th className="num">Valor</th><th /></tr></thead>
            <tbody>{(todos ? lista : lista.slice(0, POR_TELA)).map(({ l, quem, caixaFechado }) => {
              const sai = l.tipo === "despesa" || l.tipo === "sangria", risco = l.estornadoEm ? "text-suave line-through" : "";
              return (
                <tr key={l.id}>
                  <td className={`tabular-nums ${risco}`}>{dataCurta(l.data)}</td><td className={risco}>{TIPOS[l.tipo]}</td>
                  <td className={risco}>{l.ordemId ? <Link href={`/painel/os/${l.ordemId}`} className="text-vermelho underline">OS {l.ordemId}</Link> : [l.categoria, l.descricao].filter(Boolean).join(": ")}</td>
                  <td className={risco}>{FORMAS[l.forma]}</td><td className={risco}>{quem ?? "Automático"}</td>
                  <td className={`num font-semibold ${risco || (sai ? "text-perigo" : "")}`}>{sai && "- "}{reais(l.valorCents)}</td>
                  <td className="num text-sm">
                    {l.estornadoEm ? <span className="text-suave">Estornado: {l.estornoMotivo}</span>
                      : caixaFechado && !l.cobrancaId ? <span className="text-suave">Caixa fechado</span>
                      : <AcaoForm acao={estornar} ocultos={{ lancamentoId: l.id }} confirmar={l.cobrancaId ? "O Pix será devolvido ao cliente pelo Mercado Pago. Continuar?" : undefined} perguntar="Motivo do estorno:" silencioso><button className="font-semibold text-perigo">Estornar</button></AcaoForm>}
                  </td>
                </tr>
              );
            })}</tbody>
          </table>
        )}
        {!todos && lista.length > POR_TELA && <Link href={`?mes=${mes}&todos=1`} className="btn btn-leve btn-p mt-3">Ver todos do mês</Link>}
      </section>
    </div>
  );
}
