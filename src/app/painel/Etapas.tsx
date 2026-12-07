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
      <div role="group" aria-label="Etapas" className="sticky top-14 z-[5] -mx-4 -mt-6 mb-4 grid grid-cols-5 gap-1 border-b border-linha bg-nevoa px-2 py-2 md:hidden">
        {etapas.map((e) => {
          const on = e.chave === atual;
          return (
            <button key={e.chave} type="button" aria-pressed={on} aria-label={`${e.nome}: ${e.n}`} onClick={() => { setAtual(e.chave); window.scrollTo({ top: 0 }); }}
              className={`flex min-h-14 flex-col items-center justify-center rounded-xl px-0.5 leading-tight ${on ? "bg-vermelho text-white shadow-sm" : e.n ? "bg-white text-tinta" : "text-suave"}`}>
              <span className="text-lg font-bold tabular-nums">{e.n}</span>
              <span className="text-[0.7rem] font-semibold">{e.curto}</span>
            </button>
          );
        })}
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
