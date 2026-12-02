"use client";

import { useState } from "react";
import { abrirCaixa } from "@/app/acoes";
import { centavos, reais } from "@/lib/util";
import { AcaoForm } from "./AcaoForm";
import { Campo } from "./basicos";

/**
 * Abre o caixa de onde a pessoa estiver (pátio, OS ou tela do caixa).
 * Já vem com o que o último fechamento deixou na gaveta; o motivo só é pedido se o valor mudar.
 */
export function AbrirCaixa({ anterior }: { anterior?: number }) {
  const [valor, setValor] = useState(anterior === undefined ? "" : (anterior / 100).toFixed(2).replace(".", ","));
  const diferente = anterior !== undefined && centavos(valor || "0") !== anterior;
  return (
    <AcaoForm acao={abrirCaixa} className="flex flex-wrap items-end gap-3">
      {anterior !== undefined && <p className="basis-full text-sm text-suave">O último fechamento deixou {reais(anterior)} na gaveta.</p>}
      <Campo rotulo="Dinheiro na gaveta (troco)" className="w-48">
        <input name="inicial" inputMode="decimal" className="entrada" placeholder="0,00" value={valor} onChange={(e) => setValor(e.target.value)} />
      </Campo>
      {diferente && (
        <Campo rotulo="Motivo da diferença" className="min-w-48 flex-1">
          <input name="obs" className="entrada" maxLength={500} placeholder="Levei para o banco, pus mais troco…" required />
        </Campo>
      )}
      <button className="btn">Abrir caixa</button>
    </AcaoForm>
  );
}
