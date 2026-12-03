"use client";

import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";

export type Pedido = {
  /** Pergunta ou aviso, como "Fechar o caixa? Depois disso…". */
  texto?: string;
  /** Pede um texto obrigatório (motivo), com este rótulo. */
  campo?: string;
  /** Texto do botão que confirma; em geral o mesmo do botão que abriu. */
  botao: string;
  perigo?: boolean;
};

/**
 * Janela do próprio app no lugar de confirm() e prompt() do navegador, que no celular
 * são feias e fáceis de fechar sem querer. `perguntar` resolve com o texto digitado
 * ("" sem campo) ou null se a pessoa voltou.
 */
export function usePergunta() {
  const [pedido, setPedido] = useState<Pedido | null>(null);
  const resposta = useRef<((v: string | null) => void) | null>(null);
  const janela = useRef<HTMLDialogElement>(null);
  const id = useId();

  useEffect(() => { if (pedido && !janela.current?.open) janela.current?.showModal(); }, [pedido]);

  const terminar = (v: string | null) => {
    resposta.current?.(v);
    resposta.current = null;
    setPedido(null);
  };
  const perguntar = (p: Pedido) => new Promise<string | null>((ok) => { resposta.current?.(null); resposta.current = ok; setPedido(p); });

  const elemento = pedido && createPortal(
    <dialog ref={janela} className="pergunta" aria-labelledby={`${id}-t`} onClose={() => terminar(null)}
      onClick={(e) => { if (e.target === e.currentTarget) e.currentTarget.close(); /* toque fora */ }}>
      <form className="space-y-4 p-5" onSubmit={(e) => {
        e.preventDefault();
        e.stopPropagation(); // no React, o envio atravessa o portal e chegaria ao formulário que abriu a janela
        const v = pedido.campo ? String(new FormData(e.currentTarget).get("resposta") ?? "").trim() : "";
        if (pedido.campo && !v) return;
        resposta.current?.(v);
        resposta.current = null;
        janela.current?.close();
      }}>
        <p id={`${id}-t`} className="text-lg font-semibold leading-snug">{pedido.texto ?? pedido.campo}</p>
        {pedido.campo && (
          <label className="campo">
            {pedido.texto && <span>{pedido.campo}</span>}
            <input name="resposta" className="entrada" maxLength={200} required autoFocus autoComplete="off" aria-label={pedido.campo} />
          </label>
        )}
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" className="btn btn-leve" onClick={() => janela.current?.close()}>Voltar</button>
          <button className={`btn ${pedido.perigo ? "bg-perigo hover:bg-perigo/90" : ""}`} autoFocus={!pedido.campo}>{pedido.botao}</button>
        </div>
      </form>
    </dialog>,
    document.body,
  );
  return [elemento, perguntar] as const;
}
