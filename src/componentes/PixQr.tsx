import QRCode from "qrcode";
import { reais } from "@/lib/util";
import { Copiar } from "./Copiar";

export async function PixQr({ cobranca }: { cobranca: { codigo: string; valorCents: number; txid: string } }) {
  const img = await QRCode.toDataURL(cobranca.codigo, { margin: 1, width: 220 });
  return (
    <div className="flex flex-wrap items-center gap-4">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={img} width={160} height={160} alt="QR Code do Pix" />
      <div className="space-y-2">
        <p className="font-bold">Pix de {reais(cobranca.valorCents)}</p>
        <Copiar texto={cobranca.codigo} rotulo="Copiar código Pix" />
        <p className="break-all text-sm text-suave">Identificador: {cobranca.txid}</p>
      </div>
    </div>
  );
}
