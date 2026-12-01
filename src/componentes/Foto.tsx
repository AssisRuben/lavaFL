"use client";

import { useState } from "react";
import { enviarFoto } from "@/app/acoes";

/** Reduz a foto no próprio celular antes de enviar (economiza dados e espaço). */
async function reduzir(arquivo: File): Promise<Blob> {
  const img = await createImageBitmap(arquivo);
  const k = Math.min(1, 1600 / Math.max(img.width, img.height));
  const cv = document.createElement("canvas");
  cv.width = Math.round(img.width * k);
  cv.height = Math.round(img.height * k);
  cv.getContext("2d")!.drawImage(img, 0, 0, cv.width, cv.height);
  return new Promise((ok, erro) => cv.toBlob((b) => (b ? ok(b) : erro(new Error("falha"))), "image/jpeg", 0.8));
}

export function BotaoFoto({ ordemId, tipo, rotulo }: { ordemId: number; tipo: "entrada" | "saida"; rotulo: string }) {
  const [msg, setMsg] = useState("");
  const [ocupado, setOcupado] = useState(false);
  return (
    <div>
      <label className={`btn btn-leve btn-p ${ocupado ? "opacity-50" : "cursor-pointer"}`}>
        {ocupado ? "Enviando…" : rotulo}
        <input type="file" accept="image/*" capture="environment" className="sr-only" disabled={ocupado}
          onChange={async (e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (!f) return;
            setOcupado(true);
            setMsg("");
            try {
              const fd = new FormData();
              fd.set("id", String(ordemId));
              fd.set("tipo", tipo);
              fd.set("foto", new File([await reduzir(f)], "foto.jpg", { type: "image/jpeg" }));
              setMsg((await enviarFoto(null, fd))?.erro ?? "");
            } catch {
              setMsg("Não foi possível enviar. Verifique a conexão e tente de novo.");
            }
            setOcupado(false);
          }} />
      </label>
      {msg && <p className="mt-1 text-sm text-perigo">{msg}</p>}
    </div>
  );
}
