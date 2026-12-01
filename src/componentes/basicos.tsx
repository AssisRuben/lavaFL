import type { ReactNode } from "react";
import type { Status } from "@/db/schema";
import { STATUS } from "@/lib/util";

export const Placa = ({ v }: { v: string }) => <span className="placa"><b>{v.slice(0, 3)} {v.slice(3)}</b></span>;

const COR: Record<Status, string> = {
  agendado: "bg-agua-clara text-agua-forte", aguardando: "bg-alerta-clara text-alerta", lavando: "bg-turquesa-clara text-turquesa-texto",
  acabamento: "bg-turquesa-clara text-turquesa-texto", pronto: "bg-ok-clara text-ok", entregue: "bg-nevoa text-suave",
  cancelado: "bg-perigo-clara text-perigo", faltou: "bg-perigo-clara text-perigo",
};
export const EtiquetaStatus = ({ s }: { s: Status }) => <span className={`etiqueta ${COR[s]}`}>{STATUS[s]}</span>;

export const Campo = ({ rotulo, children, className = "" }: { rotulo: string; children: ReactNode; className?: string }) => (
  <label className={`campo ${className}`}><span>{rotulo}</span>{children}</label>
);

export const Vazio = ({ children }: { children: ReactNode }) => <p className="py-4 text-sm text-suave">{children}</p>;

export const Numero = ({ rotulo, valor, detalhe }: { rotulo: string; valor: string; detalhe?: string }) => (
  <div className="cartao">
    <p className="text-sm text-suave">{rotulo}</p>
    <p className="text-2xl font-bold tabular-nums">{valor}</p>
    {detalhe && <p className="text-sm text-suave">{detalhe}</p>}
  </div>
);
