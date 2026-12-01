import type { Porte } from "@/db/schema";
import { duracao, reais } from "@/lib/util";
import { total, type ServicoOpcao } from "./Servicos";

export function BarraTotal({ servicos, porte, ids, rotulo }: { servicos: ServicoOpcao[]; porte: Porte | ""; ids: number[]; rotulo: string }) {
  const t = total(servicos, porte, ids);
  return (
    <div className="barra-baixo fixed inset-x-0 bottom-0 border-t border-linha bg-white">
      <div className="mx-auto flex max-w-2xl items-center justify-between gap-4 px-4 py-3">
        <p className="leading-tight">
          <span className="block text-xl font-bold tabular-nums">{reais(t.cents)}</span>
          <span className="text-sm text-suave">{t.min ? `cerca de ${duracao(t.min)}` : "Escolha um serviço"}</span>
        </p>
        <button className="btn btn-destaque">{rotulo}</button>
      </div>
    </div>
  );
}
