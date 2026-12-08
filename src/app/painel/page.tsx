import type { Metadata } from "next";
import Link from "next/link";
import { and, asc, eq, gte, inArray, lt, or } from "drizzle-orm";
import { AbrirCaixa } from "@/componentes/AbrirCaixa";
import { Atualizador } from "@/componentes/Atualizador";
import { BotaoStatus } from "@/componentes/BotaoStatus";
import { Placa } from "@/componentes/basicos";
import { clientes, db, ordens, usuarios, veiculos, type Status } from "@/db";
import { exigir } from "@/lib/auth";
import { caixaAberto, ultimoFechado } from "@/lib/ordens";
import { resumoItens, somaPaga } from "@/lib/consultas";
import { dataLocal, horaLocal, limitesDia } from "@/lib/tempo";
import { duracao, PORTES, reais, STATUS } from "@/lib/util";
import { Etapas } from "./Etapas";

export const metadata: Metadata = { title: "Pátio" };

const COLUNAS: Status[] = ["agendado", "aguardando", "lavando", "acabamento", "pronto"];
const CURTO: Partial<Record<Status, string>> = { agendado: "Agenda", aguardando: "Fila", lavando: "Lavando", acabamento: "Acabando", pronto: "Pronto" };
const VAZIO: Partial<Record<Status, string>> = {
  agendado: "Nenhum horário marcado para hoje.",
  aguardando: "Ninguém na fila.",
  lavando: "Nenhum carro sendo lavado.",
  acabamento: "Nenhum carro no acabamento.",
  pronto: "Nenhum carro esperando o dono.",
};
const PROXIMO: Partial<Record<Status, [Status, string][]>> = {
  agendado: [["aguardando", "Chegou"]],
  aguardando: [["lavando", "Iniciar lavagem"]],
  lavando: [["acabamento", "Acabamento"], ["pronto", "Pronto"]],
  acabamento: [["pronto", "Pronto"]],
};

export default async function Patio() {
  const u = await exigir();
  const recepcao = u.papel !== "lavador";
  const [ini, fim] = limitesDia(dataLocal());
  const linhas = await db.select({
    o: ordens, cliente: clientes.nome, placa: veiculos.placa, modelo: veiculos.modelo, cor: veiculos.cor, resp: usuarios.nome, itens: resumoItens, pago: somaPaga,
  }).from(ordens)
    .innerJoin(clientes, eq(clientes.id, ordens.clienteId)).innerJoin(veiculos, eq(veiculos.id, ordens.veiculoId)).leftJoin(usuarios, eq(usuarios.id, ordens.responsavelId))
    .where(or(
      inArray(ordens.status, ["aguardando", "lavando", "acabamento", "pronto"]),
      and(eq(ordens.status, "agendado"), gte(ordens.inicioPrevisto, ini), lt(ordens.inicioPrevisto, fim)),
    )).orderBy(asc(ordens.inicioPrevisto));
  const [caixa, anterior] = recepcao ? await Promise.all([caixaAberto(), ultimoFechado()]) : [];
  const agora = Date.now();

  return (
    <>
      <Atualizador />
      <h1 className="sr-only">Pátio</h1>
      <Etapas topo={recepcao && !caixa && linhas.length > 0 && (
        <div className="cartao mb-4 space-y-2 border-alerta bg-alerta-clara">
          <p className="font-semibold">O caixa está fechado. Abra para receber os pagamentos de hoje.</p>
          <AbrirCaixa anterior={anterior?.contadoCents ?? undefined} />
        </div>
      )} etapas={COLUNAS.map((s) => {
          const daColuna = linhas.filter((l) => l.o.status === s);
          return {
            chave: s, nome: s === "agendado" ? "Agendados hoje" : STATUS[s], curto: CURTO[s] ?? STATUS[s], n: daColuna.length, conteudo: (
              <div className="space-y-3">
                {!daColuna.length && (
                  <div className="rounded-xl border border-dashed border-linha px-4 py-6 text-center">
                    <p className="text-sm text-suave">{VAZIO[s]}</p>
                    {recepcao && s === "agendado" && <Link href="/painel/agenda" className="mt-2 inline-block text-sm font-semibold text-vermelho underline underline-offset-2">Ver a agenda</Link>}
                  </div>
                )}
                {daColuna.map(({ o, ...l }) => {
                  const atraso = (s === "agendado" || s === "aguardando") && o.inicioPrevisto.getTime() < agora - 10 * 60_000;
                  const fimPrev = new Date((o.inicioEm ?? o.inicioPrevisto).getTime() + o.duracaoMin * 60_000);
                  const aberto = o.totalCents - l.pago;
                  return (
                    <article key={o.id} className="cartao space-y-2 p-3">
                      <Link href={`/painel/os/${o.id}`} className="block space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <Placa v={l.placa} />
                          <span className={`text-sm font-semibold tabular-nums ${atraso ? "text-perigo" : "text-suave"}`}>
                            {s === "agendado" || s === "aguardando" ? horaLocal(o.inicioPrevisto)
                              : s === "pronto" ? `desde ${horaLocal(o.prontoEm ?? o.criadoEm)}` : `até ${horaLocal(fimPrev)}`}
                          </span>
                        </div>
                        <p className="font-semibold leading-tight">{l.itens}</p>
                        <p className="text-sm text-suave">
                          {[l.modelo || PORTES[o.porte], l.cor, l.cliente.split(" ")[0], duracao(o.duracaoMin)].filter(Boolean).join(", ")}
                        </p>
                        {o.obs && <p className="rounded bg-alerta-clara px-2 py-1 text-sm">{o.obs}</p>}
                        <div className="flex flex-wrap gap-1.5">
                          {s === "agendado" && o.confirmadoEm && <span className="etiqueta bg-ok-clara text-ok">Confirmado</span>}
                          {s === "aguardando" && !o.vistoria && <span className="etiqueta bg-alerta-clara text-alerta">Sem vistoria</span>}
                          {l.resp && ["lavando", "acabamento"].includes(s) && <span className="etiqueta">{l.resp.split(" ")[0]}</span>}
                          {recepcao && s === "pronto" && <span className={`etiqueta ${aberto > 0 ? "bg-alerta-clara text-alerta" : "bg-ok-clara text-ok"}`}>{aberto > 0 ? `Receber ${reais(aberto)}` : "Pago"}</span>}
                        </div>
                      </Link>
                      <div className="flex flex-wrap gap-2">
                        {PROXIMO[s]?.map(([para, nome], i) => (
                          <BotaoStatus key={para} id={o.id} placa={l.placa} de={s} para={para} rotulo={nome} className="flex-1"
                            botao={`btn btn-p w-full ${i || s === "agendado" ? "btn-leve" : ""}`} />
                        ))}
                        {s === "pronto" && recepcao && (aberto > 0
                          ? <Link href={`/painel/os/${o.id}#pagamento`} className="btn btn-p btn-destaque w-full">Receber</Link>
                          : <BotaoStatus id={o.id} placa={l.placa} de={s} para="entregue" rotulo="Entregar" className="flex-1" botao="btn btn-p w-full" />)}
                      </div>
                    </article>
                  );
                })}
              </div>
            ),
          };
        })} />
    </>
  );
}
