import type { Metadata } from "next";
import Link from "next/link";
import { desc, eq, isNotNull } from "drizzle-orm";
import { abrirCaixa, estornar, fecharCaixa, lancarDespesa, movimentarCaixa } from "@/app/acoes";
import { AcaoForm } from "@/componentes/AcaoForm";
import { Campo, Numero, Vazio } from "@/componentes/basicos";
import { caixas, db, lancamentos, usuarios, type Forma } from "@/db";
import { exigir } from "@/lib/auth";
import { caixaAberto, esperadoEmDinheiro } from "@/lib/ordens";
import { dataHora, dataLocal, horaLocal } from "@/lib/tempo";
import { CATEGORIAS_DESPESA, FORMAS, reais } from "@/lib/util";

export const metadata: Metadata = { title: "Caixa" };

export default async function Caixa() {
  const u = await exigir("dono", "caixa");
  const caixa = await caixaAberto();
  const [lancs, esperado, fechados, equipe] = await Promise.all([
    caixa ? db.select({ l: lancamentos, quem: usuarios.nome }).from(lancamentos).leftJoin(usuarios, eq(usuarios.id, lancamentos.usuarioId))
      .where(eq(lancamentos.caixaId, caixa.id)).orderBy(desc(lancamentos.id)) : [],
    caixa ? esperadoEmDinheiro(db, caixa) : 0,
    db.select().from(caixas).where(isNotNull(caixas.fechadoEm)).orderBy(desc(caixas.id)).limit(10),
    db.select({ id: usuarios.id, nome: usuarios.nome }).from(usuarios),
  ]);
  const dono = u.papel === "dono"; // quem conta a gaveta não vê o esperado
  const formas = (Object.keys(FORMAS) as Forma[]).filter((f) => dono || f !== "dinheiro");
  const anterior = fechados[0];
  const nomes = new Map(equipe.map((e) => [e.id, e.nome]));
  const soma = (f: Forma) => lancs.filter(({ l }) => l.tipo === "receita" && l.forma === f && !l.estornadoEm).reduce((s, { l }) => s + l.valorCents, 0);

  return (
    <div className="space-y-4">
      <h1>Caixa</h1>
      {!caixa ? (
        <AcaoForm acao={abrirCaixa} className="cartao grid max-w-md grid-cols-1 gap-3">
          {anterior && <p className="text-sm text-suave">O último fechamento deixou {reais(anterior.contadoCents!)} na gaveta.</p>}
          <Campo rotulo="Dinheiro na gaveta (troco)"><input name="inicial" inputMode="decimal" className="entrada" placeholder="0,00" /></Campo>
          {anterior && <Campo rotulo="Motivo, se o valor for diferente"><input name="obs" className="entrada" maxLength={500} placeholder="Levei para o banco, pus mais troco…" /></Campo>}
          <button className="btn">Abrir caixa</button>
        </AcaoForm>
      ) : (
        <>
          <p className="text-suave">Aberto por <b>{nomes.get(caixa.abertoPor)}</b>, {dataHora(caixa.abertoEm)}, com {reais(caixa.inicialCents)}.{caixa.aberturaObs && ` Motivo do valor: ${caixa.aberturaObs}`}</p>
          <div className={`grid gap-3 ${dono ? "grid-cols-2 lg:grid-cols-5" : "grid-cols-1 sm:grid-cols-3"}`}>
            {dono && <Numero rotulo="Dinheiro na gaveta" valor={reais(esperado)} />}
            {formas.map((f) => <Numero key={f} rotulo={`Recebido em ${FORMAS[f].toLowerCase()}`} valor={reais(soma(f))} />)}
          </div>
          <div className="grid items-start gap-4 lg:grid-cols-2">
            <details className="cartao">
              <summary className="font-bold">Pôr ou retirar dinheiro</summary>
              <AcaoForm acao={movimentarCaixa} limpar className="flex flex-wrap items-end gap-3 pt-3">
                <Campo rotulo="Movimento"><select name="tipo" className="entrada"><option value="sangria">Retirar (sangria)</option><option value="suprimento">Pôr (suprimento)</option></select></Campo>
                <Campo rotulo="Valor" className="w-28"><input name="valor" inputMode="decimal" className="entrada" required /></Campo>
                <Campo rotulo="Descrição" className="flex-1"><input name="descricao" className="entrada" /></Campo>
                <button className="btn btn-leve">Registrar</button>
              </AcaoForm>
              <p className="pt-2 text-sm text-suave">Pôr é só para troco ou dinheiro do dono. Não use para venda: use <Link href="/painel/nova" className="font-semibold text-agua underline">Novo carro</Link> e receba na OS.</p>
            </details>
            <details className="cartao">
              <summary className="font-bold">Fechar caixa</summary>
              <AcaoForm acao={fecharCaixa} confirmar="Fechar o caixa? Depois disso os pagamentos não podem ser estornados." className="flex flex-wrap items-end gap-3 pt-3">
                <Campo rotulo="Dinheiro contado" className="w-36"><input name="contado" inputMode="decimal" className="entrada" required /></Campo>
                <Campo rotulo="Observação" className="flex-1"><input name="obs" className="entrada" maxLength={500} /></Campo>
                <button className="btn">Fechar caixa</button>
              </AcaoForm>
              <p className="pt-2 text-sm text-suave">Conte o dinheiro da gaveta, com o troco. Se a contagem não bater, a observação é obrigatória.</p>
            </details>
          </div>
        </>
      )}

      <details className="cartao">
        <summary className="font-bold">Lançar despesa</summary>
        <AcaoForm acao={lancarDespesa} limpar className="grid gap-3 pt-3 sm:grid-cols-2 lg:grid-cols-5">
          <Campo rotulo="Valor"><input name="valor" inputMode="decimal" className="entrada" required /></Campo>
          <Campo rotulo="Categoria"><select name="categoria" className="entrada">{CATEGORIAS_DESPESA.map((c) => <option key={c}>{c}</option>)}</select></Campo>
          <Campo rotulo="Pago com"><select name="forma" className="entrada">{Object.entries(FORMAS).map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></Campo>
          <Campo rotulo="Data"><input type="date" name="data" className="entrada" defaultValue={dataLocal()} max={dataLocal()} required /></Campo>
          <Campo rotulo="Descrição"><input name="descricao" className="entrada" /></Campo>
          <div><button className="btn btn-leve">Lançar</button></div>
        </AcaoForm>
        <p className="pt-2 text-sm text-suave">Despesa em dinheiro sai da gaveta e usa a data de hoje.</p>
      </details>

      {caixa && (
        <section className="cartao overflow-x-auto">
          <h2>Movimento deste caixa</h2>
          {!lancs.length ? <Vazio>Nenhum movimento ainda.</Vazio> : (
            <table className="mt-2 w-full min-w-[36rem]">
              <thead><tr><th>Hora</th><th>Descrição</th><th>Forma</th><th>Quem</th><th className="num">Valor</th><th /></tr></thead>
              <tbody>{lancs.map(({ l, quem }) => {
                const sai = l.tipo === "despesa" || l.tipo === "sangria";
                return (
                  <tr key={l.id} className={l.estornadoEm ? "text-suave line-through" : ""}>
                    <td className="tabular-nums">{horaLocal(l.criadoEm)}</td>
                    <td>{l.ordemId ? <Link href={`/painel/os/${l.ordemId}`} className="text-agua underline">OS {l.ordemId}</Link> : [l.categoria, l.descricao].filter(Boolean).join(": ")}</td>
                    <td>{FORMAS[l.forma]}</td><td>{quem ?? "Automático"}</td>
                    <td className={`num font-semibold ${sai ? "text-perigo" : ""}`}>{sai && "- "}{reais(l.valorCents)}</td>
                    <td className="num">{u.papel === "dono" && !l.estornadoEm && <AcaoForm acao={estornar} ocultos={{ lancamentoId: l.id }} confirmar={l.cobrancaId ? "O Pix será devolvido ao cliente pelo Mercado Pago. Continuar?" : undefined} perguntar="Motivo do estorno:" silencioso><button className="text-sm font-semibold text-perigo">Estornar</button></AcaoForm>}</td>
                  </tr>
                );
              })}</tbody>
            </table>
          )}
        </section>
      )}

      {fechados.length > 0 && (
        <section className="cartao overflow-x-auto">
          <h2>Fechamentos recentes</h2>
          <table className="mt-2 w-full min-w-[44rem]">
            <thead><tr><th>Abertura</th><th>Fechamento</th>{dono && <th className="num">Esperado</th>}<th className="num">Contado</th>{dono && <th className="num">Diferença</th>}<th>Obs.</th></tr></thead>
            <tbody>{fechados.map((c) => {
              const dif = c.contadoCents! - c.esperadoCents!;
              return <tr key={c.id}><td>{dataHora(c.abertoEm)}<span className="block text-sm text-suave">{nomes.get(c.abertoPor)}</span></td><td>{dataHora(c.fechadoEm!)}<span className="block text-sm text-suave">{nomes.get(c.fechadoPor!)}</span></td>{dono && <td className="num">{reais(c.esperadoCents!)}</td>}<td className="num">{reais(c.contadoCents!)}</td>{dono && <td className={`num font-semibold ${dif < 0 ? "text-perigo" : dif > 0 ? "text-ok" : ""}`}>{reais(dif)}</td>}<td>{c.aberturaObs && <span className="block">Abriu com {reais(c.inicialCents)}: {c.aberturaObs}</span>}{c.obs}</td></tr>;
            })}</tbody>
          </table>
        </section>
      )}
    </div>
  );
}
