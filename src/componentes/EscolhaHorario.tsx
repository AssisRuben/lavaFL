"use client";

import { useEffect, useRef, useState } from "react";
import type { Porte } from "@/db/schema";

type Dia = { data: string; rotulo: string };

/**
 * Dias e horários livres para a duração escolhida. Informe serviços ou a ordem (remarcação).
 * `inicial`: vindo da agenda; a hora fica marcada assim que aparecer entre as livres.
 */
export function EscolhaHorario({ dias, porte, ids, ordemId, inicial }: {
  dias: Dia[]; porte?: Porte | ""; ids?: number[]; ordemId?: number; inicial?: { data: string; hora?: string };
}) {
  const [data, setData] = useState(dias.some((d) => d.data === inicial?.data) ? inicial!.data : dias[0]?.data ?? "");
  const [hora, setHora] = useState("");
  const pendente = useRef(inicial?.hora ?? "");
  const [livres, setLivres] = useState<string[] | null>(null);
  const [falhou, setFalhou] = useState(false);
  const consulta = ordemId ? `ordem=${ordemId}` : porte && ids?.length ? `porte=${porte}&servicos=${[...ids].sort().join(",")}` : "";

  useEffect(() => {
    setHora("");
    setLivres(null);
    setFalhou(false);
    if (!consulta || !data) return;
    const ctl = new AbortController();
    fetch(`/api/horarios?data=${data}&${consulta}`, { signal: ctl.signal })
      .then((r) => (r.ok ? r.json() : Promise.reject(r.status)))
      .then((j: { horarios: string[] }) => {
        setLivres(j.horarios);
        if (pendente.current && j.horarios.includes(pendente.current)) setHora(pendente.current);
        pendente.current = "";
      })
      .catch(() => { if (!ctl.signal.aborted) setFalhou(true); });
    return () => ctl.abort();
  }, [data, consulta]);

  if (!consulta) return <p className="text-sm text-suave">Escolha o serviço para ver os horários.</p>;
  if (!dias.length) return <p className="text-sm text-suave">Sem dias abertos para agendamento. Fale com a gente pelo WhatsApp.</p>;
  return (
    <div className="space-y-3">
      <input type="hidden" name="data" value={data} />
      <input type="hidden" name="hora" value={hora} />
      <div className="flex gap-2 overflow-x-auto p-1" role="group" aria-label="Dia">
        {dias.map((d) => (
          <button key={d.data} type="button" aria-pressed={data === d.data} onClick={() => { pendente.current = ""; setData(d.data); }}
            className={`btn btn-p flex-none ${data === d.data ? "" : "btn-leve"}`}>{d.rotulo}</button>
        ))}
      </div>
      <div className="grid grid-cols-4 gap-2 sm:grid-cols-6" role="group" aria-label="Horário">
        {livres?.map((h) => (
          <button key={h} type="button" aria-pressed={hora === h} onClick={() => setHora(h)}
            className={`btn btn-p tabular-nums ${hora === h ? "" : "btn-leve"}`}>{h}</button>
        ))}
      </div>
      {falhou && <p className="text-sm text-perigo">Não foi possível carregar os horários. Toque no dia de novo.</p>}
      {!livres && !falhou && <p className="text-sm text-suave">Carregando horários…</p>}
      {livres?.length === 0 && <p className="text-sm text-suave">Sem horário livre neste dia. Tente outro.</p>}
    </div>
  );
}
