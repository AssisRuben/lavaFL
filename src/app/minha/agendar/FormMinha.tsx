"use client";

import { useState } from "react";
import { AcaoForm } from "@/componentes/AcaoForm";
import { Campo, Placa } from "@/componentes/basicos";
import { BarraTotal } from "@/componentes/BarraTotal";
import { EscolhaHorario } from "@/componentes/EscolhaHorario";
import { disponiveis, EscolhaPorte, EscolhaServicos, type ServicoOpcao } from "@/componentes/Servicos";
import type { Porte } from "@/db/schema";
import { PORTES } from "@/lib/util";
import { agendar } from "../acoes";

type Carro = { placa: string; porte: Porte; modelo: string };

export function FormMinha({ servicos, dias, carros, copia }: {
  servicos: ServicoOpcao[]; dias: { data: string; rotulo: string }[]; carros: Carro[]; copia: { placa: string; ids: number[] } | null;
}) {
  const inicial = carros.find((x) => x.placa === copia?.placa) ?? carros[0];
  const [placa, setPlaca] = useState(inicial?.placa ?? "");
  const [porteNovo, setPorteNovo] = useState<Porte | "">("");
  const carro = carros.find((x) => x.placa === placa);
  const porte = carro?.porte ?? porteNovo;
  const [ids, setIds] = useState<number[]>(() => disponiveis(servicos, inicial?.porte ?? "", copia?.ids ?? []));
  const trocar = (p: string) => {
    setPlaca(p);
    setIds(disponiveis(servicos, carros.find((x) => x.placa === p)?.porte ?? porteNovo, ids));
  };
  return (
    <AcaoForm acao={agendar} className="grid grid-cols-1 gap-8">
      <section className="space-y-3">
        <h2>Qual veículo?</h2>
        <div className="grid gap-2 sm:grid-cols-2">
          {carros.map((v) => (
            <label key={v.placa} className="opcao">
              <input type="radio" name="_carro" checked={placa === v.placa} onChange={() => trocar(v.placa)} />
              <Placa v={v.placa} /><span className="text-sm text-suave">{v.modelo || PORTES[v.porte]}</span>
            </label>
          ))}
          <label className="opcao"><input type="radio" name="_carro" checked={!carro} onChange={() => trocar("")} />Outro veículo</label>
        </div>
        {carro ? <><input type="hidden" name="placa" value={carro.placa} /><input type="hidden" name="porte" value={carro.porte} /></> : (
          <div className="space-y-3">
            <Campo rotulo="Placa"><input name="placa" className="entrada uppercase" maxLength={8} autoComplete="off" placeholder="ABC1D23" required /></Campo>
            <EscolhaPorte porte={porteNovo} mudar={(p) => { setPorteNovo(p); setIds(disponiveis(servicos, p, ids)); }} />
          </div>
        )}
      </section>
      <section className="space-y-3"><h2>O que vamos fazer?</h2><EscolhaServicos servicos={servicos} porte={porte} ids={ids} mudar={setIds} unico /></section>
      <section className="space-y-3"><h2>Quando?</h2><EscolhaHorario dias={dias} porte={porte} ids={ids} /></section>
      <Campo rotulo="Observação (opcional)"><textarea name="obs" className="entrada" rows={2} maxLength={500} /></Campo>
      <BarraTotal servicos={servicos} porte={porte} ids={ids} rotulo="Confirmar horário" />
    </AcaoForm>
  );
}
