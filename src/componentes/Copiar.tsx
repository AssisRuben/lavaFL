"use client";

import { useState } from "react";

type Props = { texto: string; rotulo: string; copiado?: string; classe?: string };

export function Copiar({ texto, rotulo, copiado = "Copiado", classe = "btn btn-leve btn-p" }: Props) {
  const [ok, setOk] = useState(false);
  return (
    <button type="button" className={classe} onClick={async () => {
      try { await navigator.clipboard.writeText(texto); setOk(true); setTimeout(() => setOk(false), 2500); }
      catch { window.prompt("Copie:", texto); }
    }}>{ok ? copiado : rotulo}</button>
  );
}
