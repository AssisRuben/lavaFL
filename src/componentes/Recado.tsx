"use client";

import Link from "next/link";
import { useEffect, useRef, useState, useTransition } from "react";
import { desfazerStatus } from "@/app/acoes";
import { Icone } from "./Icones";

/** `desfazer`: id da ordem cuja última mudança de etapa pode ser desfeita. `link`: atalho, como "Responder". */
type Recado = { texto: string; erro?: boolean; desfazer?: number; link?: { href: string; rotulo: string } };

const EVENTO = "lavafl:recado";
const DURACAO_MS = 10_000;

/** Mostra um recado no rodapé. Funciona mesmo que o botão que o chamou já tenha saído da tela. */
export const recado = (r: Recado) => window.dispatchEvent(new CustomEvent<Recado>(EVENTO, { detail: r }));

export function Recados() {
  const [atual, setAtual] = useState<(Recado & { n: number }) | null>(null);
  const [desfazendo, iniciar] = useTransition();
  const parado = useRef(false); // com o dedo ou o foco no recado, ele não some

  useEffect(() => {
    let n = 0;
    const ouvir = (e: Event) => setAtual({ ...(e as CustomEvent<Recado>).detail, n: ++n });
    window.addEventListener(EVENTO, ouvir);
    return () => window.removeEventListener(EVENTO, ouvir);
  }, []);

  useEffect(() => {
    if (!atual) return;
    const t = setInterval(() => { if (!parado.current) setAtual((a) => (a?.n === atual.n ? null : a)); }, DURACAO_MS);
    return () => clearInterval(t);
  }, [atual]);

  const desfazer = (id: number) => iniciar(async () => {
    const fd = new FormData();
    fd.set("id", String(id));
    const r = await desfazerStatus(null, fd);
    recado(r?.erro ? { texto: r.erro, erro: true } : { texto: r?.ok ?? "Desfeito." });
  });

  return (
    <div role="status" aria-live="polite"
      className="pointer-events-none fixed inset-x-0 bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-30 flex justify-center px-4 md:bottom-6">
      {atual && (
        <div key={atual.n} onPointerEnter={() => (parado.current = true)} onPointerLeave={() => (parado.current = false)}
          onFocus={() => (parado.current = true)} onBlur={() => (parado.current = false)}
          className={`pointer-events-auto flex w-full max-w-md items-center gap-3 rounded-xl py-2 pl-4 pr-2 font-medium shadow-lg ${atual.erro ? "bg-perigo text-white" : "escuro bg-marinho text-white"}`}>
          <p className="min-w-0 flex-1 py-1.5">{atual.texto}</p>
          {atual.link && (
            <Link href={atual.link.href} onClick={() => setAtual(null)}
              className="grid min-h-11 flex-none place-items-center rounded-lg px-3 font-bold text-turquesa hover:bg-white/10">{atual.link.rotulo}</Link>
          )}
          {atual.desfazer && (
            <button type="button" disabled={desfazendo} onClick={() => desfazer(atual.desfazer!)}
              className="min-h-11 flex-none rounded-lg px-3 font-bold text-turquesa hover:bg-white/10 disabled:opacity-50">
              {desfazendo ? "Desfazendo…" : "Desfazer"}
            </button>
          )}
          <button type="button" aria-label="Fechar aviso" onClick={() => setAtual(null)} className="grid size-11 flex-none place-items-center rounded-lg text-white/80 hover:bg-white/10"><Icone nome="fechar" className="size-5" /></button>
        </div>
      )}
    </div>
  );
}
