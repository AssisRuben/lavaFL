import type { Metadata } from "next";
import Link from "next/link";
import { and, asc, eq, gte, lt } from "drizzle-orm";
import { removerBloqueio, salvarBloqueio } from "@/app/acoes";
import { AcaoForm } from "@/componentes/AcaoForm";
import { Atualizador } from "@/componentes/Atualizador";
import { Campo, EtiquetaStatus, Placa, Vazio } from "@/componentes/basicos";
import { bloqueios, clientes, db, ordens, veiculos } from "@/db";
import { exigir } from "@/lib/auth";
import { resumoItens } from "@/lib/consultas";
import { horariosDoDia, lerConfig } from "@/lib/ordens";
import { dataCurta, dataLocal, diaSemana, ehData, horaLocal, limitesDia, somaDias } from "@/lib/tempo";
import { duracao, formataTelefone } from "@/lib/util";

export const metadata: Metadata = { title: "Agenda" };

export default async function Agenda({ searchParams }: PageProps<"/painel/agenda">) {
  await exigir("dono", "caixa");
  const q = (await searchParams).data;
  const data = ehData(q) ? q : dataLocal();
  const [ini, fim] = limitesDia(data);
  const [linhas, [fechado], cfg, livres] = await Promise.all([
    db.select({ o: ordens, cliente: clientes.nome, telefone: clientes.telefone, placa: veiculos.placa, itens: resumoItens }).from(ordens)
      .innerJoin(clientes, eq(clientes.id, ordens.clienteId)).innerJoin(veiculos, eq(veiculos.id, ordens.veiculoId))
      .where(and(gte(ordens.inicioPrevisto, ini), lt(ordens.inicioPrevisto, fim))).orderBy(asc(ordens.inicioPrevisto)),
    db.select().from(bloqueios).where(eq(bloqueios.data, data)),
    lerConfig(), horariosDoDia(db, data, 30, { publico: false }),
  ]);
  const h = cfg.horarios[diaSemana(data)];
  const dias = Array.from({ length: 7 }, (_, i) => somaDias(data, i - 1));
  const marcados = linhas.filter((l) => !["cancelado", "faltou"].includes(l.o.status)).length;
  const podeMarcar = data >= dataLocal() && !fechado && !!h;
  const novo = (hora?: string) => `/painel/nova?data=${data}${hora ? `&hora=${hora}` : ""}`;
  return (
    <div className="space-y-4">
      <Atualizador segundos={60} />
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="mr-auto">Agenda</h1>
        {podeMarcar && <Link href={novo()} className="btn btn-destaque btn-p">Agendar neste dia</Link>}
        <form className="flex gap-2"><input type="date" name="data" defaultValue={data} key={data} className="entrada w-auto" aria-label="Ir para a data" /><button className="btn btn-leve">Ir</button></form>
      </div>
      <nav className="flex gap-2 overflow-x-auto p-1" aria-label="Dias">
        {dias.map((d) => <Link key={d} href={`/painel/agenda?data=${d}`} aria-current={d === data ? "date" : undefined} className={`btn btn-p flex-none ${d === data ? "" : "btn-leve"}`}>{d === dataLocal() ? "Hoje" : dataCurta(d)}</Link>)}
      </nav>
      <p className="text-suave">
        {fechado ? `Fechado: ${fechado.motivo}.` : h ? `Aberto das ${h.abre} às ${h.fecha}.` : "A loja não abre neste dia."}{" "}
        {marcados} {marcados === 1 ? "carro" : "carros"}.
      </p>
      {!linhas.length ? <div className="cartao"><Vazio>Nada marcado para este dia.</Vazio></div> : (
        <>
          {/* No celular, cartões; a tabela fica para telas largas. */}
          <ul className="space-y-3 md:hidden">
            {linhas.map(({ o, ...l }) => (
              <li key={o.id}>
                <Link href={`/painel/os/${o.id}`} className="cartao flex gap-3">
                  <span className="w-12 flex-none">
                    <b className="block text-lg tabular-nums">{horaLocal(o.inicioPrevisto)}</b>
                    <span className="text-sm text-suave">{duracao(o.duracaoMin)}</span>
                  </span>
                  <span className="min-w-0 flex-1 space-y-1">
                    <span className="flex flex-wrap items-center justify-between gap-2"><Placa v={l.placa} /><EtiquetaStatus s={o.status} /></span>
                    <span className="block font-semibold leading-tight">{l.itens}</span>
                    <span className="block text-sm text-suave">
                      {[l.cliente, formataTelefone(l.telefone)].filter(Boolean).join(", ")}
                      {o.confirmadoEm && <b className="text-ok"> · Confirmado</b>}
                    </span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
          <div className="cartao overflow-x-auto max-md:hidden">
          <table className="w-full min-w-[40rem]">
            <thead><tr><th>Hora</th><th>Veículo</th><th>Cliente</th><th>Serviço</th><th>Situação</th></tr></thead>
            <tbody>
              {linhas.map(({ o, ...l }) => (
                <tr key={o.id}>
                  <td className="font-bold tabular-nums">{horaLocal(o.inicioPrevisto)}<span className="block text-sm font-normal text-suave">{duracao(o.duracaoMin)}</span></td>
                  <td><Link href={`/painel/os/${o.id}`}><Placa v={l.placa} /></Link></td>
                  <td>{l.cliente}<span className="block text-sm text-suave">{formataTelefone(l.telefone)}</span></td>
                  <td>{l.itens}</td>
                  <td><EtiquetaStatus s={o.status} />{o.confirmadoEm && <span className="block text-sm text-ok">Confirmado</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        </>
      )}
      {podeMarcar && livres.length > 0 && (
        <section className="space-y-2" aria-label="Horários livres">
          <h2>Horários livres <span className="text-sm font-normal text-suave">para 30 min. Toque para agendar.</span></h2>
          <div className="flex flex-wrap gap-2">
            {livres.map((hr) => <Link key={hr} href={novo(hr)} className="btn btn-leve btn-p tabular-nums">{hr}</Link>)}
          </div>
        </section>
      )}
      {data >= dataLocal() && (fechado
        ? <AcaoForm acao={removerBloqueio} ocultos={{ data }} silencioso><button className="btn btn-leve">Reabrir este dia</button></AcaoForm>
        : h && (
          <details className="cartao">
            <summary className="font-semibold">Fechar este dia (feriado, chuva)</summary>
            <AcaoForm acao={salvarBloqueio} ocultos={{ data }} className="flex flex-wrap items-end gap-3 pt-3">
              <Campo rotulo="Motivo" className="flex-1"><input name="motivo" className="entrada" required /></Campo>
              <button className="btn btn-leve">Fechar dia</button>
            </AcaoForm>
            <p className="pt-2 text-sm text-suave">Quem já está marcado não é avisado automaticamente: remarque ou cancele cada um.</p>
          </details>
        ))}
    </div>
  );
}
