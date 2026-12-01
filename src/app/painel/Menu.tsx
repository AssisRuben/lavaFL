"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Icone, type NomeIcone } from "@/componentes/Icones";
import { Simbolo } from "@/componentes/Marca";

/** `barra`: fica na barra de baixo do celular; os demais vão para o menu lateral. */
export type ItemMenu = { href: string; nome: string; icone: NomeIcone; barra?: boolean; aviso?: number };

const ITEM = "flex min-h-16 flex-col items-center justify-center gap-0.5 text-xs font-semibold";
const pilula = (on: boolean) => `relative grid h-8 w-14 place-items-center rounded-full ${on ? "bg-agua-clara shadow-sm" : ""}`;

export function Menu({ loja, links, podeCriar }: { loja: string; links: ItemMenu[]; podeCriar: boolean }) {
  const p = usePathname();
  const [alvo, setAlvo] = useState(""); // já marcado no toque, antes de a tela abrir
  const [aberto, setAberto] = useState(false);
  const gaveta = useRef<HTMLDialogElement>(null);

  useEffect(() => { setAlvo(""); gaveta.current?.close(); }, [p]);
  useEffect(() => { // girou ou ampliou para a versão de computador com a gaveta aberta
    const m = window.matchMedia("(min-width: 48rem)");
    const fechar = () => { if (m.matches) gaveta.current?.close(); };
    m.addEventListener("change", fechar);
    return () => m.removeEventListener("change", fechar);
  }, []);

  const aqui = (h: string) => (h === "/painel/whatsapp" && p.startsWith("/painel/simulador")) || (h === "/painel" ? p === h || p.startsWith("/painel/os") : p.startsWith(h));
  const ativo = (h: string) => (alvo ? alvo === h : aqui(h));
  const ir = (h: string) => {
    if (h === p) { setAlvo(""); gaveta.current?.close(); } // já está nesta tela: o endereço não muda
    else setAlvo(h);
  };
  const comuns = (l: ItemMenu) => ({ href: l.href, onNavigate: () => ir(l.href), "aria-current": ativo(l.href) ? "page" as const : undefined });

  const outros = links.filter((l) => !l.barra);
  const avisos = outros.reduce((n, l) => n + (l.aviso ?? 0), 0);
  const noMenu = aberto || outros.some((l) => ativo(l.href));
  return (
    <>
      <header className="escuro sticky top-0 z-10 bg-marinho text-white">
        <div className="mx-auto flex min-h-14 max-w-7xl items-center gap-4 px-4 md:min-h-0 md:pt-2">
          <span className="flex items-center gap-2 font-titulo text-lg font-extrabold uppercase tracking-tight"><Simbolo className="h-9" />{loja}</span>
          {podeCriar && <Link href="/painel/nova" className={`btn btn-leve btn-p ml-auto font-bold text-marinho ${p === "/painel" ? "" : "max-md:hidden"}`}>Novo carro</Link>}
        </div>
        <nav className="mx-auto flex max-w-7xl gap-1 overflow-x-auto px-2 max-md:hidden" aria-label="Principal">
          {links.map((l) => (
            <Link key={l.href} {...comuns(l)} className={`flex-none border-b-4 px-3 py-2.5 font-medium ${ativo(l.href) ? "border-turquesa" : "border-transparent text-white/75 hover:text-white"}`}>
              {l.nome}
              {!!l.aviso && <span className="ml-1.5 rounded-full bg-turquesa px-1.5 text-sm font-bold text-marinho">{l.aviso}</span>}
            </Link>
          ))}
        </nav>
      </header>

      <nav className="barra-baixo fixed inset-x-0 bottom-0 z-20 flex border-t border-linha bg-white md:hidden" aria-label="Principal">
        {links.filter((l) => l.barra).map((l) => (
          <Link key={l.href} {...comuns(l)} className={`${ITEM} flex-1 ${ativo(l.href) && !aberto ? "text-agua" : "text-suave"}`}>
            <span className={pilula(ativo(l.href) && !aberto)}><Icone nome={l.icone} cheio={ativo(l.href) && !aberto} /></span>{l.nome}
          </Link>
        ))}
        <button type="button" aria-haspopup="dialog" aria-expanded={aberto} onClick={() => { gaveta.current?.showModal(); setAberto(true); }}
          className={`${ITEM} flex-1 ${noMenu ? "text-agua" : "text-suave"}`}>
          <span className={pilula(noMenu)}>
            <Icone nome="menu" cheio={noMenu} />
            {avisos > 0 && <span className="absolute -top-1 right-1 rounded-full bg-turquesa px-1.5 text-xs font-bold text-marinho">{avisos}<span className="sr-only"> aguardando resposta</span></span>}
          </span>
          Menu
        </button>
      </nav>

      <dialog ref={gaveta} className="gaveta" aria-label="Menu" onClose={() => setAberto(false)}
        onClick={(e) => { if (e.target === e.currentTarget) e.currentTarget.close(); /* toque fora */ }}>
        <div className="flex h-full flex-col">
          <div className="escuro flex min-h-14 items-center justify-between bg-marinho pl-4 pr-1 text-white">
            <span className="font-titulo font-bold">Menu</span>
            <button type="button" aria-label="Fechar menu" className="grid size-12 place-items-center" onClick={() => gaveta.current?.close()}><Icone nome="fechar" /></button>
          </div>
          <nav className="flex-1 overflow-y-auto p-2" aria-label="Outras opções">
            {outros.map((l) => (
              <Link key={l.href} {...comuns(l)} className={`flex min-h-13 items-center gap-3 rounded-xl px-3 font-semibold ${ativo(l.href) ? "bg-agua-clara text-agua shadow-sm" : ""}`}>
                <Icone nome={l.icone} cheio={ativo(l.href)} />
                <span className="min-w-0 flex-1 leading-tight">{l.nome}</span>
                {!!l.aviso && <span className="rounded-full bg-turquesa px-1.5 text-sm font-bold text-marinho">{l.aviso}</span>}
              </Link>
            ))}
          </nav>
        </div>
      </dialog>
    </>
  );
}
