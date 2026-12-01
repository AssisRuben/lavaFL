"use client";

import type { Porte } from "@/db/schema";
import { duracao, PORTES, reais } from "@/lib/util";

export type ServicoOpcao = {
  id: number; nome: string; descricao: string; adicional: boolean;
  precos: Partial<Record<Porte, { precoCents: number; duracaoMin: number }>>;
};

export function total(servicos: ServicoOpcao[], porte: Porte | "", ids: number[]) {
  return servicos.reduce((t, s) => {
    const p = porte && ids.includes(s.id) ? s.precos[porte] : undefined;
    return p ? { cents: t.cents + p.precoCents, min: t.min + p.duracaoMin } : t;
  }, { cents: 0, min: 0 });
}

export const disponiveis = (servicos: ServicoOpcao[], porte: Porte | "", ids: number[]) =>
  ids.filter((i) => porte && servicos.find((s) => s.id === i)?.precos[porte]);

export function EscolhaPorte({ porte, mudar }: { porte: Porte | ""; mudar: (p: Porte) => void }) {
  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-5" role="radiogroup" aria-label="Porte do veículo">
      {(Object.keys(PORTES) as Porte[]).map((p) => (
        <label key={p} className="opcao">
          <input type="radio" name="porte" value={p} checked={porte === p} onChange={() => mudar(p)} required />
          <span className="font-semibold">{PORTES[p]}</span>
        </label>
      ))}
    </div>
  );
}

/** `unico`: só um serviço principal (site). No balcão é livre. */
export function EscolhaServicos({ servicos, porte, ids, mudar, unico }: {
  servicos: ServicoOpcao[]; porte: Porte | ""; ids: number[]; mudar: (ids: number[]) => void; unico?: boolean;
}) {
  if (!porte) return <p className="text-sm text-suave">Escolha o porte para ver os preços.</p>;
  const lista = servicos.filter((s) => s.precos[porte]);
  const principais = new Set(lista.filter((s) => !s.adicional).map((s) => s.id));

  const item = (s: ServicoOpcao) => {
    const p = s.precos[porte]!;
    const radio = unico && !s.adicional;
    return (
      <label key={s.id} className="opcao">
        <input
          type={radio ? "radio" : "checkbox"} name={radio ? "_principal" : undefined} checked={ids.includes(s.id)}
          onChange={(e) => mudar(radio
            ? [...ids.filter((i) => !principais.has(i)), s.id]
            : e.target.checked ? [...ids, s.id] : ids.filter((i) => i !== s.id))}
        />
        <span className="min-w-0 flex-1">
          <span className="block font-semibold">{s.nome}</span>
          {s.descricao && <span className="block text-sm text-suave">{s.descricao}</span>}
        </span>
        <span className="num">
          <span className="block font-semibold">{reais(p.precoCents)}</span>
          <span className="block text-sm text-suave">{duracao(p.duracaoMin)}</span>
        </span>
      </label>
    );
  };
  const extras = lista.filter((s) => s.adicional);
  return (
    <div className="space-y-2">
      {lista.filter((s) => !s.adicional).map(item)}
      {extras.length > 0 && <p className="pt-2 text-sm font-semibold">Adicionais</p>}
      {extras.map(item)}
      {ids.map((i) => <input key={i} type="hidden" name="servicoIds" value={i} />)}
    </div>
  );
}
