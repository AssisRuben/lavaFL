"use client";

import { useState, useTransition, type ReactNode } from "react";
import { receberPagamento } from "@/app/acoes";
import { AbrirCaixa } from "@/componentes/AbrirCaixa";
import { recado } from "@/componentes/Recado";
import type { Forma } from "@/db/schema";
import { centavos, FORMAS, reais } from "@/lib/util";

const NA_FORMA: Record<Forma, string> = { pix: "no Pix", dinheiro: "em dinheiro", debito: "no débito", credito: "no crédito" };
const texto = (cents: number) => (cents / 100).toFixed(2).replace(".", ",");

type Props = {
  id: number; aberto: number; caixa: boolean;
  /** Quanto o último fechamento deixou na gaveta, para abrir o caixa daqui. */
  anteriorCaixa?: number;
  /** Área do QR Code (gerar, enviar, conferir). Aparece ao escolher Pix. */
  pix?: ReactNode;
  /** Pix do Mercado Pago: a baixa é sozinha, o registro à mão fica escondido. */
  automatico: boolean;
  inicial?: Forma;
};

/** Escolher a forma não registra nada: o recebimento só vale no botão que diz o valor e a forma. */
export function Receber({ id, aberto, caixa, anteriorCaixa, pix, automatico, inicial }: Props) {
  const [forma, setForma] = useState<Forma | undefined>(inicial);
  const [valor, setValor] = useState(texto(aberto));
  const [base, setBase] = useState(aberto);
  const [erro, setErro] = useState("");
  const [enviando, iniciar] = useTransition();
  if (base !== aberto) { setBase(aberto); setValor(texto(aberto)); } // recebeu uma parte ou o total mudou

  const cents = centavos(valor);
  function registrar() {
    if (!forma || !cents) return;
    setErro("");
    iniciar(async () => {
      const fd = new FormData();
      fd.set("id", String(id));
      fd.set("forma", forma);
      fd.set("valor", valor);
      const r = await receberPagamento(null, fd);
      if (r?.erro) setErro(r.erro);
      else recado({ texto: `Recebido ${reais(cents)} ${NA_FORMA[forma]}.` });
    });
  }

  const manual = forma && (caixa ? (
    <div className="grid grid-cols-1 gap-3">
      <label className="campo"><span>Valor a receber</span>
        <input name="valor" inputMode="decimal" className="entrada text-xl font-bold" value={valor} onChange={(e) => setValor(e.target.value)} required />
      </label>
      <button type="button" className="btn btn-destaque w-full text-lg" disabled={enviando || !cents} onClick={registrar}>
        {!cents ? "Confira o valor" : forma === "pix" && pix && !automatico ? `Confirmar Pix recebido: ${reais(cents)}` : `Receber ${reais(cents)} ${NA_FORMA[forma]}`}
      </button>
      {erro && <p role="alert" className="rounded-lg bg-perigo-clara px-3 py-2 text-sm font-medium text-perigo">{erro}</p>}
    </div>
  ) : (
    <div className="space-y-2 rounded-xl bg-alerta-clara p-3">
      <p className="font-semibold">O caixa está fechado. Abra aqui para registrar {NA_FORMA[forma]}.</p>
      <AbrirCaixa anterior={anteriorCaixa} />
    </div>
  ));

  return (
    <div className="space-y-3">
      <p>Em aberto: <b>{reais(aberto)}</b></p>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" role="radiogroup" aria-label="Forma de pagamento">
        {(Object.keys(FORMAS) as Forma[]).map((f) => (
          <label key={f} className="opcao justify-center font-semibold">
            <input type="radio" name="forma" value={f} checked={forma === f} onChange={() => { setForma(f); setErro(""); }} className="sr-only" />{FORMAS[f]}
          </label>
        ))}
      </div>
      {forma === "pix" && pix}
      {forma === "pix" && pix && automatico ? (
        <details>
          <summary className="text-sm font-semibold text-vermelho">O cliente pagou por outra chave Pix?</summary>
          <div className="pt-3">
            <p className="mb-3 text-sm text-suave">Só registre à mão se o dinheiro já caiu na conta. O Pix do QR Code dá baixa sozinho.</p>
            {manual}
          </div>
        </details>
      ) : manual}
    </div>
  );
}
