import type { Metadata } from "next";
import Link from "next/link";
import { AcaoForm } from "@/componentes/AcaoForm";
import { Atualizador } from "@/componentes/Atualizador";
import { Campo, EtiquetaStatus, Placa, Vazio } from "@/componentes/basicos";
import { Topo } from "@/componentes/Marca";
import { db } from "@/db";
import { atendimentosDo, ultimaLavagem, veiculosDo } from "@/lib/atendimentos";
import { exigirCliente } from "@/lib/clienteAuth";
import { fimPrevisto, lerConfig } from "@/lib/ordens";
import { dataHora } from "@/lib/tempo";
import { PORTES, reais } from "@/lib/util";
import { novoVeiculo, preferencias, sairDeTudo } from "./acoes";

export const metadata: Metadata = { title: "Minha área" };

const ETAPAS = ["aguardando", "lavando", "acabamento", "pronto"] as const;
const NOMES = { aguardando: "Na fila", lavando: "Lavando", acabamento: "Acabamento", pronto: "Pronto" };

export default async function Minha() {
  const { cliente } = await exigirCliente();
  const [cfg, abertos, historico, carros, ultima] = await Promise.all([
    lerConfig(), atendimentosDo(db, cliente.id, "abertos"), atendimentosDo(db, cliente.id, "historico", 20), veiculosDo(db, cliente.id), ultimaLavagem(db, cliente.id),
  ]);
  const entregues = historico.filter((h) => h.o.status === "entregue");
  return (
    <>
      <Topo nome={cfg.nome}><h1>Oi, {cliente.nome.split(" ")[0]}</h1></Topo>
      <main className="mx-auto max-w-2xl space-y-6 px-4 pb-8">
      {abertos.length > 0 && <Atualizador segundos={30} />}
      {abertos.map(({ o, placa, modelo, itens, pago }) => {
        const etapa = ETAPAS.indexOf(o.status as (typeof ETAPAS)[number]);
        const aberto = o.totalCents - pago;
        return (
          <Link key={o.id} href={`/o/${o.token}`} className="cartao block space-y-3">
            <div className="flex items-start justify-between gap-3">
              <div><p className="font-semibold">{itens}</p><p className="text-sm text-suave">{modelo}</p></div>
              <Placa v={placa} />
            </div>
            {etapa < 0 ? <p className="text-lg font-semibold">{dataHora(o.inicioPrevisto)}</p> : (
              <>
                <ol className="grid grid-cols-4 gap-1.5 text-sm">
                  {ETAPAS.map((e, i) => (
                    <li key={e} aria-current={i === etapa ? "step" : undefined} className={`border-t-4 pt-1 ${i <= etapa ? "border-turquesa font-semibold" : "border-linha text-suave"}`}>{NOMES[e]}</li>
                  ))}
                </ol>
                {o.status !== "pronto" && <p>Previsão: <b>{fimPrevisto(o)}</b></p>}
              </>
            )}
            <p className="text-sm font-semibold text-agua">{etapa < 0 ? "Ver, mudar ou cancelar" : aberto > 0 ? `Ver e pagar ${reais(aberto)}` : "Ver detalhes e fotos"}</p>
          </Link>
        );
      })}

      <div className="flex flex-wrap gap-2">
        <Link href="/minha/agendar" className="btn btn-destaque">Agendar lavagem</Link>
        {ultima && <Link href={`/minha/agendar?repetir=${ultima.id}`} className="btn btn-leve">Repetir: {ultima.itens}</Link>}
      </div>

      <section className="cartao space-y-3">
        <h2>Meus veículos</h2>
        <ul className="flex flex-wrap gap-4">
          {carros.map((v) => <li key={v.id}><Placa v={v.placa} /><p className="mt-1 text-sm text-suave">{[v.modelo || PORTES[v.porte], v.cor].filter(Boolean).join(", ")}</p></li>)}
        </ul>
        <details>
          <summary className="font-semibold text-agua">Adicionar veículo</summary>
          <AcaoForm acao={novoVeiculo} limpar className="grid grid-cols-2 gap-3 pt-3">
            <Campo rotulo="Placa"><input name="placa" className="entrada uppercase" maxLength={8} autoComplete="off" required /></Campo>
            <Campo rotulo="Porte"><select name="porte" className="entrada">{Object.entries(PORTES).map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></Campo>
            <Campo rotulo="Modelo"><input name="modelo" className="entrada" /></Campo>
            <Campo rotulo="Cor"><input name="cor" className="entrada" /></Campo>
            <button className="btn btn-leve">Adicionar</button>
          </AcaoForm>
        </details>
      </section>

      <section className="cartao">
        <h2>Histórico</h2>
        {!entregues.length && !historico.length ? <Vazio>Suas lavagens aparecem aqui.</Vazio> : (
          <ul className="mt-2 divide-y divide-linha">
            {historico.map(({ o, placa, itens }) => (
              <li key={o.id}>
                <Link href={`/o/${o.token}`} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
                  <span className="min-w-0 flex-1"><b>{itens}</b><span className="block text-sm text-suave">{placa}, {dataHora(o.entregueEm ?? o.inicioPrevisto)}</span></span>
                  <span className="num font-semibold">{reais(o.totalCents)}</span>
                  {o.status !== "entregue" && <EtiquetaStatus s={o.status} />}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      <details className="cartao">
        <summary className="font-bold">Meus dados</summary>
        <AcaoForm acao={preferencias} className="grid grid-cols-1 gap-3 py-3">
          <Campo rotulo="Nome"><input name="nome" className="entrada" defaultValue={cliente.nome} required /></Campo>
          <label className="opcao"><input type="checkbox" name="promo" defaultChecked={cliente.aceitaPromo} />Quero receber promoções pelo WhatsApp</label>
          <button className="btn btn-leve">Salvar</button>
        </AcaoForm>
        <AcaoForm acao={sairDeTudo} confirmar="Sair deste e de todos os outros aparelhos?"><button className="btn btn-perigo">Sair de todos os aparelhos</button></AcaoForm>
      </details>
      </main>
    </>
  );
}
