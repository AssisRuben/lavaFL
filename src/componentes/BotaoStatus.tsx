"use client";

import { useState, useTransition } from "react";
import { mudarStatus } from "@/app/acoes";
import type { Status } from "@/db/schema";
import { DESFAZIVEIS, STATUS } from "@/lib/util";
import { usePergunta } from "./Pergunta";
import { recado } from "./Recado";

type Props = {
  id: number; placa: string; de: Status; para: Status; rotulo: string;
  className?: string; botao?: string; confirmar?: string; perguntar?: string;
};

/**
 * Muda a etapa da ordem. O cartão costuma sair da tela na hora (vai para outra coluna),
 * por isso a confirmação e o "Desfazer" aparecem no recado do rodapé, e não aqui.
 */
export function BotaoStatus({ id, placa, de, para, rotulo, className = "", botao = "btn", confirmar, perguntar }: Props) {
  const [enviando, iniciar] = useTransition();
  const [erro, setErro] = useState("");
  const [janela, pergunta] = usePergunta();

  async function clicar() {
    let motivo = "";
    if (confirmar || perguntar) {
      const r = await pergunta({ texto: confirmar, campo: perguntar?.replace(/:\s*$/, ""), botao: rotulo, perigo: para === "cancelado" });
      if (r === null) return;
      motivo = r;
    }
    setErro("");
    iniciar(async () => {
      const fd = new FormData();
      Object.entries({ id, de, para, motivo }).forEach(([k, v]) => fd.set(k, String(v)));
      const r = await mudarStatus(null, fd);
      if (r?.erro) setErro(r.erro);
      else recado({ texto: [`${placa} foi para ${STATUS[para]}.`, r?.ok].filter(Boolean).join(" "), desfazer: DESFAZIVEIS.includes(para) ? id : undefined });
    });
  }

  return (
    <div className={className}>
      <button type="button" disabled={enviando} onClick={clicar} className={botao}>{rotulo}</button>
      {janela}
      {erro && <p role="alert" className="mt-2 rounded-lg bg-perigo-clara px-3 py-2 text-sm font-medium text-perigo">{erro}</p>}
    </div>
  );
}
