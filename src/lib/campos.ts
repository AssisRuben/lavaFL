import { z } from "zod";
import { formaEnum, porteEnum, statusEnum } from "@/db/schema";
import { ehData } from "./tempo";
import { centavos, placaBR, telefoneBR } from "./util";

// Leitura e validação dos formulários.
export const texto = (max = 200) => z.string().trim().max(max, "Texto muito longo.").default("");
export const obrigatorio = (nome: string, max = 120) => z.string({ error: `Informe ${nome}.` }).trim().min(1, `Informe ${nome}.`).max(max, "Texto muito longo.");
export const id = z.coerce.number().int().positive();
export const inteiro = (min: number, max: number, nome: string) =>
  z.coerce.number({ error: `${nome}: valor inválido.` }).int(`${nome}: use um número inteiro.`).min(min, `${nome}: mínimo ${min}.`).max(max, `${nome}: máximo ${max}.`);
export const porte = z.enum(porteEnum.enumValues, { error: "Escolha o porte do veículo." });
export const forma = z.enum(formaEnum.enumValues, { error: "Escolha a forma de pagamento." });
export const status = z.enum(statusEnum.enumValues);
export const data = z.string().refine(ehData, "Data inválida.");
export const hora = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Horário inválido.");

export const dinheiro = z.string().default("").transform((v, ctx) => {
  const c = centavos(v || "0");
  if (c === null) { ctx.addIssue({ code: "custom", message: "Valor inválido. Use o formato 45,00." }); return z.NEVER; }
  return c;
});

export const placa = z.string().default("").transform((v, ctx) => {
  const p = placaBR(v);
  if (!p) { ctx.addIssue({ code: "custom", message: "Placa inválida. Use ABC1D23 ou ABC1234." }); return z.NEVER; }
  return p;
});

export const telefoneOpcional = z.string().default("").transform((v, ctx) => {
  if (!v.trim()) return null;
  const t = telefoneBR(v);
  if (!t) { ctx.addIssue({ code: "custom", message: "Telefone inválido. Inclua o DDD." }); return z.NEVER; }
  return t;
});

export const telefone = z.string().default("").transform((v, ctx) => {
  const t = telefoneBR(v);
  if (!t) { ctx.addIssue({ code: "custom", message: "Informe um telefone com DDD." }); return z.NEVER; }
  return t;
});

/** FormData → objeto; campos listados em `listas` viram arrays. */
export function ler<T extends z.ZodType>(esquema: T, fd: FormData, listas: string[] = []): z.output<T> {
  const o: Record<string, unknown> = {};
  for (const k of new Set(fd.keys())) o[k] = listas.includes(k) ? fd.getAll(k) : fd.get(k);
  for (const k of listas) o[k] ??= [];
  return esquema.parse(o);
}
