import type { Status } from "@/db/schema";

const ETAPAS = ["aguardando", "lavando", "acabamento", "pronto"] as const;
const NOMES = { aguardando: "Na fila", lavando: "Lavando", acabamento: "Acabamento", pronto: "Pronto" };

/** Onde o carro está, para o cliente: Na fila → Lavando → Acabamento → Pronto. Fora do pátio não aparece. */
export function Progresso({ status }: { status: Status }) {
  const etapa = ETAPAS.indexOf(status as (typeof ETAPAS)[number]);
  if (etapa < 0) return null;
  return (
    <ol className="grid grid-cols-4 gap-1.5 text-sm" aria-label="Andamento">
      {ETAPAS.map((e, i) => (
        <li key={e} aria-current={i === etapa ? "step" : undefined} className={`border-t-4 pt-1 ${i <= etapa ? "border-turquesa font-semibold" : "border-linha text-suave"}`}>{NOMES[e]}</li>
      ))}
    </ol>
  );
}
