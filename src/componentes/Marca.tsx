import type { ReactNode } from "react";

/** Símbolo da fachada. As partes em marinho seguem a cor do texto, para servir em fundo claro e escuro. */
export const Simbolo = ({ className = "h-10" }: { className?: string }) => (
  <svg viewBox="50 40 920 1240" className={`w-auto flex-none ${className}`} aria-hidden fill="none">
    <g fill="var(--color-turquesa)">
      <path d="M500 65 685 320 637 352 500 180 385 352 342 305Z" />
      <path d="M240 765C235 655 292 578 385 578H560C555 634 530 668 478 668L402 672C352 684 330 722 305 762Z" />
      <path d="M243 376C285 350 306 372 310 400 290 382 270 378 243 376Z" />
    </g>
    <g stroke="var(--color-turquesa)" strokeLinecap="round">
      <circle cx="252" cy="418" r="94" strokeWidth="32" />
      <circle cx="833" cy="203" r="66" strokeWidth="36" />
      <path d="M624 462C650 365 715 330 775 330 872 334 925 430 918 520" strokeWidth="34" />
      <path d="M748 396C815 398 852 442 852 500" strokeWidth="30" />
      <path d="M201 866C199 938 214 988 240 1030" strokeWidth="28" />
      <path d="M298 1078C325 1100 350 1112 374 1120" strokeWidth="36" />
    </g>
    <g fill="currentColor">
      <path d="M245 825C268 778 300 770 332 768L522 762C520 826 498 850 450 852L345 858 340 990 262 1062 240 1040Z" />
      <path d="M582 592Q582 573 600 572L664 568Q680 568 680 584V905L838 903C868 864 922 858 922 906L920 952 858 988 602 1008Q582 1006 582 986Z" />
      <path d="M198 568A400 400 0 1 0 888 944" stroke="currentColor" strokeWidth="64" fill="none" />
    </g>
  </svg>
);

export const Marca = ({ nome, grande }: { nome: string; grande?: boolean }) => (
  <span className={`inline-flex items-center ${grande ? "gap-4" : "gap-2.5"}`}>
    <Simbolo className={grande ? "h-20" : "h-11"} />
    <span className="font-titulo leading-none">
      <span className={`block font-extrabold uppercase tracking-tight ${grande ? "text-4xl" : "text-xl"}`}>{nome}</span>
      <span className={`mt-1 block font-semibold uppercase tracking-wide ${grande ? "text-xs" : "text-[0.625rem]"}`}>Estética automotiva</span>
    </span>
  </span>
);

/** Curva do totem: turquesa aparecendo atrás do marinho. */
const Onda = () => (
  <svg viewBox="0 0 1440 90" preserveAspectRatio="none" className="-mt-px block h-8 w-full sm:h-14" aria-hidden>
    <path fill="var(--color-turquesa)" d="M0 0H1440V34C1260 92 1080 88 900 58 660 18 420 22 0 84Z" />
    <path fill="var(--color-marinho)" d="M0 0H1440V12C1250 70 1060 70 880 44 640 10 380 2 0 58Z" />
  </svg>
);

/** Topo das telas do cliente: letreiro branco, pórtico marinho e a onda. */
export function Topo({ nome, acao, children, largura = "max-w-2xl" }: { nome: string; acao?: ReactNode; children: ReactNode; largura?: string }) {
  return (
    <header className="mb-6">
      <div className="bg-white">
        <div className={`mx-auto flex items-center justify-between gap-3 px-4 py-3 text-marinho ${largura}`}><Marca nome={nome} />{acao}</div>
        <div className="escuro rounded-t-[2rem] bg-marinho text-white">
          <div className={`mx-auto px-4 pb-3 pt-7 ${largura}`}>{children}</div>
        </div>
      </div>
      <Onda />
    </header>
  );
}

/** Entrada da equipe: o formulário fica dentro do pórtico da fachada. */
export function Portico({ nome, children }: { nome: string; children: ReactNode }) {
  return (
    <main className="flex min-h-dvh flex-col items-center px-4 pt-10 sm:pt-16">
      <p className="mb-8 text-marinho"><Marca nome={nome} grande /></p>
      <div className="w-full max-w-md flex-1 rounded-t-[3rem] border-x-[0.9rem] border-t-[1.6rem] border-marinho bg-gradient-to-b from-turquesa-clara to-white px-4 pb-10 pt-8 sm:px-8">
        {children}
      </div>
    </main>
  );
}
