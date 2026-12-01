import type { ReactNode } from "react";

// corpo: preenche quando selecionado. detalhe: por cima do corpo, fica claro no preenchido.
const DESENHOS = {
  patio: {
    corpo: <path d="M5.2 10.2 6.9 5.8A2.2 2.2 0 0 1 9 4.4h6a2.2 2.2 0 0 1 2.1 1.4l1.7 4.4a2.6 2.6 0 0 1 2.2 2.6v4.4a1 1 0 0 1-1 1h-.7v1a1.3 1.3 0 0 1-1.3 1.3h-.7a1.3 1.3 0 0 1-1.3-1.3v-1H8v1a1.3 1.3 0 0 1-1.3 1.3H6a1.3 1.3 0 0 1-1.3-1.3v-1H4a1 1 0 0 1-1-1v-4.4a2.6 2.6 0 0 1 2.2-2.6Z" />,
    detalhe: <path d="M5.8 10.2h12.4M6.8 14.1h1.4M15.8 14.1h1.4" />,
  },
  agenda: {
    corpo: <rect x="3.5" y="5" width="17" height="15.5" rx="2.5" />,
    detalhe: <><path d="M3.9 10h16.2M8 14h.1M12 14h.1M16 14h.1M8 17.2h.1M12 17.2h.1" /></>,
    fora: <path d="M8 2.8v3.4M16 2.8v3.4" />,
  },
  caixa: {
    corpo: <path d="M4.5 11h15l1.3 6.2v2.3a1.5 1.5 0 0 1-1.5 1.5H4.7a1.5 1.5 0 0 1-1.5-1.5v-2.3ZM7 3.5h7a1 1 0 0 1 1 1v3a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1v-3a1 1 0 0 1 1-1Z" />,
    detalhe: <path d="M7.6 14h.1M12 14h.1M16.4 14h.1M3.6 17.5h16.8M8.6 6h3.8" />,
    fora: <path d="M10.5 8.5V11" />,
  },
  clientes: {
    corpo: <><circle cx="9" cy="8" r="3.7" /><path d="M2.5 20v-.8A5.2 5.2 0 0 1 7.7 14h2.6a5.2 5.2 0 0 1 5.2 5.2v.8Z" /></>,
    fora: <path d="M15.5 4.6a3.7 3.7 0 0 1 0 6.8M18 14.4a5.2 5.2 0 0 1 3.5 4.9v.7" />,
  },
  whatsapp: {
    corpo: <path d="M12 3.2a8.8 8.8 0 0 0-7.6 13.2L3.2 20.8l4.5-1.2A8.8 8.8 0 1 0 12 3.2Z" />,
    detalhe: <path d="M8 12h.1M12 12h.1M16 12h.1" />,
  },
  financeiro: {
    corpo: <path d="M4 13.5h3.4V20H4ZM10.3 9h3.4v11h-3.4ZM16.6 4H20v16h-3.4Z" />,
  },
  config: {
    corpo: <path d="m10.3 2.8-.6 2.5-1.6.9-2.5-.8-1.7 3 1.9 1.7v1.8l-1.9 1.7 1.7 3 2.5-.8 1.6.9.6 2.5h3.4l.6-2.5 1.6-.9 2.5.8 1.7-3-1.9-1.7v-1.8l1.9-1.7-1.7-3-2.5.8-1.6-.9-.6-2.5Z" />,
    detalhe: <circle cx="12" cy="11" r="2.9" />,
  },
  conta: {
    corpo: <><circle cx="12" cy="8" r="4" /><path d="M4.5 20.5v-.8a5.7 5.7 0 0 1 5.7-5.7h3.6a5.7 5.7 0 0 1 5.7 5.7v.8Z" /></>,
  },
  menu: { fora: <path d="M4 6.5h16M4 12h16M4 17.5h16" /> },
  fechar: { fora: <path d="m6 6 12 12M18 6 6 18" /> },
} satisfies Record<string, { corpo?: ReactNode; detalhe?: ReactNode; fora?: ReactNode }>;

export type NomeIcone = keyof typeof DESENHOS;

export function Icone({ nome, cheio, className = "size-6" }: { nome: NomeIcone; cheio?: boolean; className?: string }) {
  const d: { corpo?: ReactNode; detalhe?: ReactNode; fora?: ReactNode } = DESENHOS[nome];
  return (
    <svg viewBox="0 0 24 24" className={`flex-none ${className}`} fill="none" stroke="currentColor" strokeWidth={cheio && !d.corpo ? 2.6 : 1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      {d.fora}
      <g fill={cheio ? "currentColor" : "none"}>{d.corpo}</g>
      <g stroke={cheio ? "#fff" : "currentColor"}>{d.detalhe}</g>
    </svg>
  );
}
