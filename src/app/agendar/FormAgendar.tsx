"use client";

import { useState, type FormEvent } from "react";
import { AcaoForm } from "@/componentes/AcaoForm";
import { BarraTotal } from "@/componentes/BarraTotal";
import { Campo } from "@/componentes/basicos";
import { EscolhaHorario } from "@/componentes/EscolhaHorario";
import { disponiveis, EscolhaPorte, EscolhaServicos, type ServicoOpcao } from "@/componentes/Servicos";
import { linkWhats } from "@/componentes/Whats";
import type { Porte } from "@/db/schema";
import { PORTES } from "@/lib/util";
import { agendarSite } from "../acoes";

export function FormAgendar({ servicos, dias, formulario, whatsapp }: {
  servicos: ServicoOpcao[]; dias: { data: string; rotulo: string }[]; formulario: boolean; whatsapp: string;
}) {
  const [porte, setPorte] = useState<Porte | "">("");
  const [ids, setIds] = useState<number[]>([]);
  const [aviso, setAviso] = useState("");

  const escolhas = (
    <>
      <section className="space-y-3">
        <h2>Qual é o seu veículo?</h2>
        <EscolhaPorte porte={porte} mudar={(p) => { setPorte(p); setIds(disponiveis(servicos, p, ids)); }} />
      </section>
      <section className="space-y-3">
        <h2>O que vamos fazer?</h2>
        <EscolhaServicos servicos={servicos} porte={porte} ids={ids} mudar={setIds} unico />
      </section>
      <section className="space-y-3">
        <h2>Quando?</h2>
        <EscolhaHorario dias={dias} porte={porte} ids={ids} />
      </section>
    </>
  );

  if (!formulario) {
    const abrir = (e: FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      const fd = new FormData(e.currentTarget);
      const nomes = servicos.filter((s) => ids.includes(s.id)).map((s) => s.nome).join(" + ");
      const dia = dias.find((d) => d.data === fd.get("data"))?.rotulo.toLowerCase();
      const texto = `Quero agendar${nomes ? `: ${nomes}` : ""}${porte ? `, ${PORTES[porte].toLowerCase()}` : ""}${fd.get("hora") ? `, ${dia} às ${fd.get("hora")}` : ""}`;
      const href = linkWhats(whatsapp, texto);
      if (href) window.location.href = href;
      else setAviso(`Mande esta mensagem no WhatsApp da loja: "${texto}"`);
    };
    return (
      <form onSubmit={abrir} className="grid grid-cols-1 gap-8">
        {escolhas}
        {aviso && <p role="status" className="rounded-lg bg-alerta-clara px-3 py-2">{aviso}</p>}
        <BarraTotal servicos={servicos} porte={porte} ids={ids} rotulo="Confirmar no WhatsApp" />
      </form>
    );
  }

  return (
    <AcaoForm acao={agendarSite} className="grid grid-cols-1 gap-8">
      {escolhas}
      <section className="space-y-3">
        <h2>Seus dados</h2>
        <div className="grid gap-3 sm:grid-cols-2">
          <Campo rotulo="Nome"><input name="nome" className="entrada" autoComplete="name" required maxLength={80} /></Campo>
          <Campo rotulo="WhatsApp com DDD"><input name="telefone" className="entrada" inputMode="tel" autoComplete="tel-national" placeholder="(11) 98765-4321" required /></Campo>
          <Campo rotulo="Placa"><input name="placa" className="entrada uppercase" autoCapitalize="characters" autoComplete="off" placeholder="ABC1D23" maxLength={8} required /></Campo>
          <Campo rotulo="Modelo (opcional)"><input name="modelo" className="entrada" placeholder="Onix prata" maxLength={60} /></Campo>
        </div>
        <Campo rotulo="Observação (opcional)"><textarea name="obs" className="entrada" rows={2} maxLength={500} /></Campo>
        <input name="site" tabIndex={-1} autoComplete="off" aria-hidden className="absolute -left-[9999px]" />
        <p className="text-sm text-suave">Usamos seu telefone só para avisar sobre este atendimento.</p>
      </section>
      <BarraTotal servicos={servicos} porte={porte} ids={ids} rotulo="Confirmar horário" />
    </AcaoForm>
  );
}
