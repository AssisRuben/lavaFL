// Limite de tentativas em memória: basta para uma única instância do sistema.
const g = globalThis as unknown as { __limites?: Map<string, number[]> };
const mapa: Map<string, number[]> = (g.__limites ??= new Map());

/** true se ainda pode; registra a tentativa. */
export function permitido(chave: string, max: number, janelaMs: number) {
  const agora = Date.now();
  if (mapa.size > 5000) for (const [k, v] of mapa) if (agora - v[v.length - 1] > 3_600_000) mapa.delete(k);
  const recentes = (mapa.get(chave) ?? []).filter((t) => agora - t < janelaMs);
  if (recentes.length >= max) return false;
  recentes.push(agora);
  mapa.set(chave, recentes);
  return true;
}

export const zerarLimite = (chave: string) => mapa.delete(chave);
