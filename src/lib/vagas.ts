import type { Status } from "@/db/schema";

// Cálculo puro da agenda por capacidade (nº de boxes). Tempos em ms.
export type Ocupacao = { ini: number; fim: number };

const MIN = 60_000;

/** Intervalo que a ordem ocupa num box. null = não ocupa. */
export function ocupacaoDe(
  o: { status: Status; inicioPrevisto: Date; inicioEm: Date | null; duracaoMin: number }, agora: number,
): Ocupacao | null {
  const dur = o.duracaoMin * MIN;
  switch (o.status) {
    case "agendado": {
      const ini = o.inicioPrevisto.getTime();
      return { ini, fim: ini + dur };
    }
    case "aguardando": { // já está no pátio: se atrasou, ocupa a partir de agora
      const ini = Math.max(o.inicioPrevisto.getTime(), agora);
      return { ini, fim: ini + dur };
    }
    case "lavando":
    case "acabamento": { // em andamento além do previsto segue ocupando
      const ini = (o.inicioEm ?? o.inicioPrevisto).getTime();
      return { ini, fim: Math.max(ini + dur, agora + 5 * MIN) };
    }
    default:
      return null;
  }
}

export function cabe(ocup: Ocupacao[], ini: number, fim: number, boxes: number) {
  const dentro = ocup.filter((o) => o.ini < fim && o.fim > ini);
  const pontos = [ini, ...dentro.map((o) => o.ini).filter((p) => p > ini)];
  return pontos.every((p) => dentro.filter((o) => o.ini <= p && o.fim > p).length < boxes);
}

export function horariosLivres(p: {
  abre: number; fecha: number; passoMin: number; duracaoMin: number; ocup: Ocupacao[]; boxes: number; aPartirDe: number;
}) {
  const livres: number[] = [];
  const dur = p.duracaoMin * MIN;
  if (p.passoMin < 1 || dur < MIN) return livres;
  for (let t = p.abre; t + dur <= p.fecha; t += p.passoMin * MIN) {
    if (t >= p.aPartirDe && cabe(p.ocup, t, t + dur, p.boxes)) livres.push(t);
  }
  return livres;
}

/** Próximo instante em que o serviço cabe, para quem chega sem hora marcada. */
export function proximaVaga(ocup: Ocupacao[], desde: number, duracaoMin: number, boxes: number) {
  const dur = duracaoMin * MIN;
  const candidatos = [desde, ...ocup.map((o) => o.fim).filter((f) => f > desde)].sort((a, b) => a - b);
  return candidatos.find((c) => cabe(ocup, c, c + dur, boxes)) ?? desde;
}
