import { createHash, createHmac, timingSafeEqual } from "node:crypto";

const h = (s: string) => createHash("sha256").update(s).digest();

/** Comparação em tempo constante. Segredo não configurado nunca confere. */
export const confere = (recebido: string | null, segredo: string | undefined) =>
  !!segredo && recebido !== null && timingSafeEqual(h(recebido), h(segredo));

export const assinaturaMeta = (corpo: string, segredo: string | undefined) =>
  segredo ? "sha256=" + createHmac("sha256", segredo).update(corpo).digest("hex") : undefined;
