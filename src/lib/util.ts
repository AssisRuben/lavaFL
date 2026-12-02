import type { Forma, Papel, Porte, Status } from "@/db/schema";

// Sem dependência de servidor: pode ser usado também no navegador.

/** Erro com mensagem feita para o usuário ler. */
export class ErroNegocio extends Error {}

export const PORTES: Record<Porte, string> = { moto: "Moto", hatch: "Hatch", seda: "Sedã", suv: "SUV", picape: "Picape" };
export const FORMAS: Record<Forma, string> = { pix: "Pix", dinheiro: "Dinheiro", debito: "Débito", credito: "Crédito" };
export const PAPEIS: Record<Papel, string> = { dono: "Dono", caixa: "Recepção/caixa", lavador: "Lavador" };
export const STATUS: Record<Status, string> = {
  agendado: "Agendado", aguardando: "Aguardando", lavando: "Lavando", acabamento: "Acabamento",
  pronto: "Pronto", entregue: "Entregue", cancelado: "Cancelado", faltou: "Não veio",
};
/** Etapas que a equipe pode desfazer logo depois do toque. Cancelar tem motivo e mexe na cobrança: não entra. */
export const DESFAZIVEIS: Status[] = ["aguardando", "lavando", "acabamento", "pronto", "entregue", "faltou"];
export const CATEGORIAS_DESPESA = [
  "Produtos", "Água e energia", "Salários e diárias", "Aluguel", "Manutenção", "Impostos", "Marketing", "Outras",
];
export const DIAS = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"];

const moeda = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
export const reais = (cents: number) => moeda.format(cents / 100).replace(/ /g, " ");

/** "1.234,56", "45", "45,5" ou "45.50" → centavos. null se inválido. */
export function centavos(v: string): number | null {
  let s = v.replace(/[R$\s]/g, "");
  if (s.includes(",")) s = s.replace(/\./g, "").replace(",", ".");
  else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, "");
  if (!/^\d{1,7}(\.\d{1,2})?$/.test(s)) return null;
  return Math.round(Number(s) * 100);
}

/** Telefone brasileiro → 55DDDNNNNNNNNN, incluindo o 9º dígito que o WhatsApp às vezes omite. */
export function telefoneBR(v: string): string | null {
  let d = v.replace(/\D/g, "").replace(/^0+/, "");
  if ((d.length === 12 || d.length === 13) && d.startsWith("55")) d = d.slice(2);
  if (d.length === 10 && /^[1-9]\d[6-9]/.test(d)) d = d.slice(0, 2) + "9" + d.slice(2);
  return /^[1-9][1-9](9\d{8}|[2-5]\d{7})$/.test(d) ? "55" + d : null;
}

export function formataTelefone(t: string | null): string {
  if (!t) return "";
  const m = t.match(/^55(\d{2})(\d{4,5})(\d{4})$/);
  return m ? `(${m[1]}) ${m[2]}-${m[3]}` : t;
}

export function placaBR(v: string): string | null {
  const p = v.toUpperCase().replace(/[^A-Z0-9]/g, "");
  return /^[A-Z]{3}\d[A-Z0-9]\d{2}$/.test(p) ? p : null;
}

// Máscaras de digitação: formatam o que já foi digitado e ignoram o que não cabe no padrão.

/** Mercosul ABC1D23 ou antiga ABC-1234: o hífen entra quando o 5º caractere é número. */
export function mascaraPlaca(v: string): string {
  const ordem = [/[A-Z]/, /[A-Z]/, /[A-Z]/, /\d/, /[A-Z\d]/, /\d/, /\d/];
  let p = "";
  for (const ch of v.toUpperCase()) if (ordem[p.length]?.test(ch)) p += ch;
  return /^[A-Z]{3}\d\d/.test(p) ? `${p.slice(0, 3)}-${p.slice(3)}` : p;
}

export const erroPlaca = (v: string) => (!v || placaBR(v) ? "" : "Placa incompleta. Use ABC1D23 ou ABC-1234.");

/** (85) 9XXXX-XXXX. Aceita colar com +55. */
export function mascaraCelular(v: string): string {
  let d = v.replace(/\D/g, "").replace(/^0+/, "");
  if (d.startsWith("55") && (d.length >= 13 || (d.length === 12 && d[2] !== "9"))) d = d.slice(2); // 12 com 9 na 3ª: DDD 55 com um dígito a mais
  d = d.slice(0, 11);
  if (d.length <= 2) return d && `(${d}`;
  return `(${d.slice(0, 2)}) ${d.slice(2, 7)}${d.length > 7 ? `-${d.slice(7)}` : ""}`;
}

const DDD = /^(1[1-9]|2[12478]|3[1-578]|4[1-9]|5[1345]|6[1-9]|7[134579]|8[1-9]|9[1-9])/;

export function erroCelular(v: string): string {
  const d = v.replace(/\D/g, "");
  if (!d) return "";
  if (d.length >= 2 && !DDD.test(d)) return `O DDD ${d.slice(0, 2)} não existe.`;
  if (d.length >= 3 && d[2] !== "9") return "Depois do DDD, o celular começa com 9.";
  return d.length === 11 ? "" : "Número incompleto. Use (85) 9XXXX-XXXX.";
}

export const duracao = (min: number) => {
  const h = Math.floor(min / 60), m = min % 60;
  return h ? `${h}h${m ? String(m).padStart(2, "0") : ""}` : `${m} min`;
};
