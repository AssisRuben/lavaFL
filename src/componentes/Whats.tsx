import { telefoneBR } from "@/lib/util";

export const linkWhats = (numero: string, texto: string) => {
  const t = telefoneBR(numero);
  return t ? `https://wa.me/${t}?text=${encodeURIComponent(texto)}` : null;
};

export function BotaoWhats({ numero, texto, rotulo }: { numero: string; texto: string; rotulo: string }) {
  const href = linkWhats(numero, texto);
  return href
    ? <a href={href} className="btn btn-destaque">{rotulo}</a>
    : <p className="text-suave">Mande &quot;{texto}&quot; no WhatsApp da loja.</p>;
}
