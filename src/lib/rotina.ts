import { atenderProxima } from "./agente";
import { reconciliar } from "./cobrancas";
import { enfileirarLembretes, enfileirarResumo } from "./ordens";
import { processarFila } from "./whatsapp/fila";

const g = globalThis as unknown as { __rotina?: boolean };

function repetir(nome: string, ms: number, fn: () => Promise<unknown>) {
  const passo = async () => {
    try { await fn(); } catch (e) { console.error(`[${nome}]`, e); }
    setTimeout(passo, ms);
  };
  setTimeout(passo, ms);
}

/** Tarefas de fundo: envio, atendimento pelo agente, conferência de Pix, lembretes e resumo do dia. Cada uma no seu ritmo. */
export function iniciarRotina() {
  if (g.__rotina) return;
  g.__rotina = true;
  repetir("envio", 1_500, () => processarFila());
  repetir("agente", 1_500, async () => { while (await atenderProxima()); });
  repetir("mercado pago", 10_000, reconciliar);
  repetir("lembretes", 60_000, async () => { await enfileirarLembretes(); await enfileirarResumo(); });
}
