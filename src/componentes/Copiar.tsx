"use client";

import { useState } from "react";

export function Copiar({ texto, rotulo }: { texto: string; rotulo: string }) {
  const [ok, setOk] = useState(false);
  return (
    <button type="button" className="btn btn-leve btn-p" onClick={async () => {
      try { await navigator.clipboard.writeText(texto); setOk(true); setTimeout(() => setOk(false), 2000); }
      catch { window.prompt("Copie:", texto); }
    }}>{ok ? "Copiado" : rotulo}</button>
  );
}
