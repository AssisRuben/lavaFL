"use client";

import { useEffect, useId, useState, type KeyboardEvent, type ReactNode } from "react";
import type { Sugestao } from "@/app/api/busca/route";

/** Busca cadastros enquanto se digita. `ativo` falso não busca (campo vazio, já escolhido etc.). */
export function useSugestoes(tipo: "placa" | "nome", termo: string, ativo: boolean) {
  const [itens, setItens] = useState<Sugestao[]>([]);
  useEffect(() => {
    if (!ativo) { setItens([]); return; }
    const ctrl = new AbortController();
    const t = setTimeout(async () => {
      try {
        const r = await fetch(`/api/busca?tipo=${tipo}&q=${encodeURIComponent(termo)}`, { signal: ctrl.signal });
        if (r.ok) setItens((await r.json()).itens);
      } catch {} // digitou de novo ou caiu a conexão: só não sugere
    }, 200);
    return () => { clearTimeout(t); ctrl.abort(); };
  }, [tipo, termo, ativo]);
  return itens;
}

type Props = {
  itens: Sugestao[];
  aberta: boolean;
  escolher: (s: Sugestao) => void;
  linha: (s: Sugestao) => ReactNode;
  /** O campo de digitação, que recebe os atributos de lista e as setas do teclado. */
  campo: (a: { role: "combobox"; "aria-expanded": boolean; "aria-controls": string; "aria-activedescendant"?: string; onKeyDown: (e: KeyboardEvent<HTMLInputElement>) => void }) => ReactNode;
};

/**
 * Lista de cadastros embaixo do campo. Tocar não tira o foco do campo (assim a lista não some
 * antes do toque valer); setas e Enter escolhem pelo teclado.
 */
export function Sugestoes({ itens, aberta, escolher, linha, campo }: Props) {
  const id = useId();
  const [marcado, setMarcado] = useState(-1);
  const mostrar = aberta && itens.length > 0;
  useEffect(() => setMarcado(-1), [itens]);

  const tecla = (e: KeyboardEvent<HTMLInputElement>) => {
    if (!mostrar) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const passo = e.key === "ArrowDown" ? 1 : -1;
      setMarcado((m) => (m + passo + itens.length) % itens.length);
    } else if (e.key === "Enter" && marcado >= 0) {
      e.preventDefault(); // não envia o formulário
      escolher(itens[marcado]);
    }
  };

  return (
    <div className="relative">
      {campo({ role: "combobox", "aria-expanded": mostrar, "aria-controls": id, "aria-activedescendant": mostrar && marcado >= 0 ? `${id}-${marcado}` : undefined, onKeyDown: tecla })}
      {mostrar && (
        <ul id={id} role="listbox" className="absolute inset-x-0 top-full z-20 mt-1 max-h-72 overflow-y-auto rounded-xl border border-linha bg-white py-1 shadow-lg">
          {itens.map((s, i) => (
            <li key={`${s.placa}-${s.cliente?.id}`} id={`${id}-${i}`} role="option" aria-selected={i === marcado}
              onPointerDown={(e) => e.preventDefault()} onClick={() => escolher(s)}
              className={`flex min-h-12 cursor-pointer flex-col justify-center px-3 py-1.5 ${i === marcado ? "bg-vermelho-claro" : "hover:bg-nevoa"}`}>
              {linha(s)}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
