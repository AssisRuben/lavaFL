import QRCode from "qrcode";
import { reais } from "@/lib/util";
import { Copiar } from "./Copiar";

type Cobranca = { codigo: string; valorCents: number; txid: string };

/** Na loja: QR Code para o cliente ler, e o identificador para conferir no extrato. */
export async function PixQr({ cobranca }: { cobranca: Cobranca }) {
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

/** No celular do cliente: o QR Code não serve no próprio aparelho, então copiar vem primeiro. */
export async function PixCliente({ cobranca }: { cobranca: Cobranca }) {
  const img = await QRCode.toDataURL(cobranca.codigo, { margin: 1, width: 220 });
  return (
    <div className="space-y-4">
      <Copiar texto={cobranca.codigo} rotulo="Copiar código Pix" copiado="Copiado! Agora cole no app do banco" classe="btn btn-destaque w-full" />
      <ol className="list-inside list-decimal space-y-1 text-suave">
        <li>Abra o app do seu banco e escolha <b className="text-tinta">Pix Copia e Cola</b>.</li>
        <li>Cole o código e confira o valor de <b className="text-tinta">{reais(cobranca.valorCents)}</b>.</li>
        <li>Confirme o pagamento.</li>
      </ol>
      <details>
        <summary className="font-semibold text-vermelho">Pagar por outro aparelho (QR Code)</summary>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={img} width={200} height={200} alt="QR Code do Pix" className="mx-auto mt-3" />
      </details>
    </div>
  );
}
