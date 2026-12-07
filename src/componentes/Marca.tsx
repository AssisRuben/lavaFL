import type { ReactNode } from "react";

/** Silhueta do carro com o brilho, do letreiro da fachada. O traço da frente segue a cor do texto, para servir em fundo claro e escuro. */
export const Simbolo = ({ className = "w-24" }: { className?: string }) => (
  <svg viewBox="0 -8 200 66" className={`h-auto flex-none ${className}`} aria-hidden>
    <path fill="currentColor" d="M3 50C20 42 44 37 70 34 84 22 102 12 124 8 140 5 152 5 162 6 140 8 118 14 98 26 92 30 86 34 80 37 54 40 28 44 3 50Z" />
    <path fill="currentColor" d="M9 56C20 50 34 47 50 46 36 49 22 52 9 56Z" />
    <g fill="var(--color-vermelho)">
      <path d="M140 6C164 4 184 14 195 30 198 35 197 40 193 43 190 31 176 16 156 11 151 9 146 8 140 6Z" />
      <path d="M66 49C104 40 150 35 187 40 189 41 188 43 186 43 152 41 108 43 66 49Z" />
    </g>
    <path fill="currentColor" d="M183-7C184 0 186 2 194 3 186 4 184 6 183 14 182 6 180 4 172 3 180 2 182 0 183-7Z" />
  </svg>
);

/** As três faixas inclinadas da fachada. */
export const Listras = ({ className = "" }: { className?: string }) => (
  <span className={`flex gap-[0.2em] ${className}`} aria-hidden>
    {[0, 1, 2].map((i) => <i key={i} className="block h-[1.15em] w-[0.3em] -skew-x-[25deg] bg-vermelho" />)}
  </span>
);

// "Mino's Lava Jato" vira "MINO'S" em cima e a tarja "LAVA JATO" embaixo.
const TARJA = /\s*[-–]?\s*lava[\s-]?jato\s*$/i;

const TAMANHO = {
  p: { carro: "w-20", nome: "text-lg", tarja: "text-[0.5rem]" },
  m: { carro: "w-24", nome: "text-xl", tarja: "text-[0.5625rem]" },
  g: { carro: "w-56", nome: "text-5xl", tarja: "text-base" },
};

export function Marca({ nome, tamanho = "m" }: { nome: string; tamanho?: keyof typeof TAMANHO }) {
  const t = TAMANHO[tamanho];
  return (
    <span className="inline-flex flex-col items-center font-titulo leading-none">
      <Simbolo className={t.carro} />
      <span className={`-mt-[0.15em] font-black uppercase italic tracking-tight ${t.nome}`}>{nome.replace(TARJA, "") || nome}</span>
      <span className={`mt-[0.35em] flex items-center gap-[0.35em] ${t.tarja}`}>
        <Listras />
        <span className="-skew-x-12 rounded-[0.25em] bg-vermelho px-[0.9em] py-[0.25em] text-white">
          <span className="block skew-x-12 font-extrabold uppercase italic tracking-wider">Lava jato</span>
        </span>
      </span>
    </span>
  );
}

/** Topo das telas do cliente: letreiro branco, o preto da fachada com as faixas e a viga vermelha. */
export function Topo({ nome, acao, children, largura = "max-w-2xl" }: { nome: string; acao?: ReactNode; children: ReactNode; largura?: string }) {
  return (
    <header className="mb-6">
      <div className="bg-white">
        <div className={`mx-auto flex items-center justify-between gap-3 px-4 py-3 text-carvao ${largura}`}><Marca nome={nome} />{acao}</div>
      </div>
      <div className="escuro relative overflow-hidden bg-carvao text-white">
        <Listras className="absolute -top-1 right-4 text-3xl opacity-90" />
        <div className={`relative mx-auto px-4 pb-4 pt-8 ${largura}`}>{children}</div>
      </div>
      <div className="h-1.5 bg-vermelho" aria-hidden />
    </header>
  );
}

/** Entrada da equipe: o letreiro preto em cima e o formulário dentro do vão, entre os pilares vermelhos. */
export function Portico({ nome, children }: { nome: string; children: ReactNode }) {
  return (
    <main className="flex min-h-dvh flex-col items-center px-4 pt-10 sm:pt-16">
      <div className="flex w-full max-w-md flex-1 flex-col">
        <div className="escuro relative overflow-hidden rounded-t-2xl bg-carvao px-4 pb-6 pt-8 text-center text-white">
          <Listras className="absolute -top-1 right-5 text-4xl" />
          <Marca nome={nome} tamanho="g" />
        </div>
        <div className="flex-1 border-x-[0.9rem] border-t-[0.6rem] border-vermelho bg-gradient-to-b from-nevoa to-white px-4 pb-10 pt-8 sm:px-8">
          {children}
        </div>
      </div>
    </main>
  );
}
