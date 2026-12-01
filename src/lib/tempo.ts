// Datas de negócio no fuso da loja, independente do fuso do servidor.
const TZ = process.env.APP_TZ || "America/Sao_Paulo";

const fmt = new Intl.DateTimeFormat("en-CA", {
  timeZone: TZ, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit",
});

function partes(d: Date) {
  return Object.fromEntries(fmt.formatToParts(d).map((p) => [p.type, p.value])) as Record<string, string>;
}

export function dataLocal(d: Date = new Date()) {
  const p = partes(d);
  return `${p.year}-${p.month}-${p.day}`;
}

export function horaLocal(d: Date) {
  const p = partes(d);
  return `${p.hour}:${p.minute}`;
}

function deslocamento(ms: number) {
  const p = partes(new Date(ms));
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - Math.floor(ms / 1000) * 1000;
}

/** Data e hora da loja → instante. */
export function instante(data: string, hora: string) {
  const alvo = Date.parse(`${data}T${hora.length === 5 ? hora + ":00" : hora}Z`);
  const t = alvo - deslocamento(alvo);
  return new Date(alvo - deslocamento(t));
}

export const ehData = (s: unknown): s is string =>
  typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s + "T12:00:00Z")) &&
  new Date(s + "T12:00:00Z").toISOString().startsWith(s);

export const diaSemana = (data: string) => new Date(data + "T12:00:00Z").getUTCDay();

export function somaDias(data: string, n: number) {
  const d = new Date(data + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export const limitesDia = (data: string) => [instante(data, "00:00"), instante(somaDias(data, 1), "00:00")] as const;

export function limitesMes(mes: string) {
  const [a, m] = mes.split("-").map(Number);
  const prox = m === 12 ? `${a + 1}-01` : `${a}-${String(m + 1).padStart(2, "0")}`;
  return [`${mes}-01`, `${prox}-01`] as const;
}

const SEM = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
export const dataCurta = (data: string) => `${SEM[diaSemana(data)]} ${data.slice(8)}/${data.slice(5, 7)}`;
export const dataHora = (d: Date) => `${dataCurta(dataLocal(d))} às ${horaLocal(d)}`;
