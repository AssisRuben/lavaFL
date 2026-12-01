"use client";

import { useState } from "react";
import { alterarItens } from "@/app/acoes";
import { AcaoForm } from "@/componentes/AcaoForm";
import { disponiveis, EscolhaPorte, EscolhaServicos, type ServicoOpcao } from "@/componentes/Servicos";
import type { Porte } from "@/db/schema";

export function EditarItens({ id, porteInicial, idsIniciais, servicos }: { id: number; porteInicial: Porte; idsIniciais: number[]; servicos: ServicoOpcao[] }) {
  const [porte, setPorte] = useState<Porte>(porteInicial);
  const [ids, setIds] = useState(idsIniciais);
  return (
    <AcaoForm acao={alterarItens} ocultos={{ id }} className="grid grid-cols-1 gap-3">
      <EscolhaPorte porte={porte} mudar={(p) => { setPorte(p); setIds(disponiveis(servicos, p, ids)); }} />
      <EscolhaServicos servicos={servicos} porte={porte} ids={ids} mudar={setIds} />
      <button className="btn btn-leve">Salvar serviços</button>
    </AcaoForm>
  );
}
