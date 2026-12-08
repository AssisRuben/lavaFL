"use client";

import { useState, type ReactNode } from "react";

type Etapa = { chave: string; nome: string; curto: string; n: number; conteudo: ReactNode };

/** Abre na primeira etapa com carro, seguindo o pátio; agendados só se não houver ninguém lá. */
const inicial = (etapas: Etapa[]) =>
  (etapas.find((e, i) => i > 0 && e.n > 0) ?? (etapas[0].n > 0 ? etapas[0] : etapas[1] ?? etapas[0])).chave;

/**
 * No computador, as colunas ficam lado a lado. No celular, uma etapa por vez,
 * com a contagem de todas numa barra que acompanha a rolagem. `topo` fica entre a barra e as colunas.
 */
export function Etapas({ etapas, topo }: { etapas: Etapa[]; topo?: ReactNode }) {
  const [atual, setAtual] = useState(() => inicial(etapas));
  return (
    <>
      <div className="sticky top-14 z-[5] -mx-4 -mt-6 mb-4 border-b border-linha bg-nevoa px-3 py-2 md:hidden">
        {/* Trilho segmentado: a etapa aberta em carvão; as outras com carro mostram o número em vermelho, vazias ficam apagadas. */}
        <div role="group" aria-label="Etapas" className="grid grid-cols-5 gap-1 rounded-2xl border border-linha bg-white p-1 shadow-sm">
          {etapas.map((e) => {
            const on = e.chave === atual;
            return (
              <button key={e.chave} type="button" aria-pressed={on} aria-label={`${e.nome}: ${e.n}`} onClick={() => { setAtual(e.chave); window.scrollTo({ top: 0 }); }}
                className={`flex min-h-13 flex-col items-center justify-center gap-0.5 rounded-xl px-0.5 leading-none ${on ? "bg-carvao text-white" : ""}`}>
                <span className={`text-lg font-bold tabular-nums ${on ? "" : e.n ? "text-vermelho" : "text-suave/60"}`}>{e.n}</span>
                <span className={`text-[0.6875rem] font-semibold ${on ? "" : e.n ? "text-tinta" : "text-suave"}`}>{e.curto}</span>
              </button>
            );
          })}
        </div>
      </div>
      {topo}
      <div className="grid items-start gap-4 md:grid-cols-2 xl:grid-cols-5">
        {etapas.map((e) => (
          <section key={e.chave} aria-label={e.nome} className={e.chave === atual ? "" : "max-md:hidden"}>
            <h2 className="mb-2 flex items-baseline justify-between max-md:sr-only">{e.nome} <span className="text-suave tabular-nums">{e.n}</span></h2>
            {e.conteudo}
          </section>
        ))}
      </div>
    </>
  );
}
