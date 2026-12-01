import Anthropic from "@anthropic-ai/sdk";
import { mcpTools, type MCPClientLike } from "@anthropic-ai/sdk/helpers/beta/mcp";
import type { Client } from "@modelcontextprotocol/sdk/client/index.js";
import OpenAI from "openai";
import { toResponseInputItems } from "openai/lib/responses/ResponseInputItems";

// Quem gera o texto. O resto do agente (regras, MCP, histórico) não sabe qual é.

export type Fala = { de: "cliente" | "loja"; texto: string; imagem?: string };
export type Pedido = { regras: string; contexto: string; falas: Fala[]; mcp: Client };
/** texto null = recusa, corte ou resposta vazia. */
export type Resposta = { texto: string | null; motivo: string };

/** `passageiro`: vale tentar de novo daqui a pouco. */
export class ErroIA extends Error {
  constructor(mensagem: string, readonly passageiro: boolean) { super(mensagem); }
}

const MAX_VOLTAS = 8;
const PADRAO = { openai: "gpt-6.2-sol", anthropic: "claude-opus-5-5" };

export function provedorIA(): keyof typeof PADRAO | null {
  if (process.env.OPENAI_API_KEY) return "openai";
  if (process.env.ANTHROPIC_API_KEY) return "anthropic";
  return null;
}

export function modeloIA(p: keyof typeof PADRAO) {
  const m = process.env.IA_MODELO;
  // Modelo de outro provedor esquecido no .env não derruba o atendimento.
  return m && m.startsWith("claude") === (p === "anthropic") ? m : PADRAO[p];
}

export async function gerar(p: Pedido): Promise<Resposta> {
  const quem = provedorIA();
  if (!quem) throw new ErroIA("Nenhuma chave de IA configurada", false);
  return quem === "openai" ? viaOpenAI(p) : viaAnthropic(p);
}

async function viaOpenAI(p: Pedido): Promise<Resposta> {
  const { tools } = await p.mcp.listTools();
  const cliente = new OpenAI({ timeout: 60_000, maxRetries: 1 });
  const input: OpenAI.Responses.ResponseInputItem[] = [
    { role: "developer", content: p.contexto },
    ...p.falas.map((f): OpenAI.Responses.ResponseInputItem => f.de === "loja"
      ? { role: "assistant", content: f.texto }
      : {
          role: "user",
          content: f.imagem
            ? [{ type: "input_text", text: f.texto }, { type: "input_image", image_url: `data:image/jpeg;base64,${f.imagem}`, detail: "auto" }]
            : f.texto,
        }),
  ];
  try {
    for (let i = 0; i < MAX_VOLTAS; i++) {
      const r = await cliente.responses.create({
        model: modeloIA("openai"), instructions: p.regras, input, store: false, max_output_tokens: 8000, reasoning: { effort: "low" },
        tools: tools.map((t) => ({ type: "function" as const, name: t.name, description: t.description, parameters: t.inputSchema as Record<string, unknown>, strict: false })),
      });
      if (r.status !== "completed") return { texto: null, motivo: r.incomplete_details?.reason ?? r.error?.message ?? String(r.status) };
      const chamadas = r.output.filter((x) => x.type === "function_call");
      if (!chamadas.length) {
        const recusa = r.output.some((x) => x.type === "message" && x.content.some((c) => c.type === "refusal"));
        return { texto: recusa ? null : r.output_text.trim() || null, motivo: recusa ? "recusa" : "fim" };
      }
      input.push(...toResponseInputItems(r.output));
      for (const c of chamadas) input.push({ type: "function_call_output", call_id: c.call_id, output: await usarFerramenta(p.mcp, c.name, c.arguments) });
    }
    return { texto: null, motivo: "voltas demais" };
  } catch (e) {
    if (e instanceof OpenAI.APIError) {
      const semCredito = e.code === "insufficient_quota"; // também vem como 429, mas não adianta insistir
      const passageiro = e instanceof OpenAI.APIConnectionError || (!semCredito && (e.status === 429 || (e.status ?? 0) >= 500));
      throw new ErroIA(`OpenAI ${e.status ?? ""} ${e.message}`, passageiro);
    }
    throw e;
  }
}

/** Executa pela via do MCP; erro de argumento ou de regra volta como texto para o modelo se corrigir. */
async function usarFerramenta(mcp: Client, nome: string, argumentos: string) {
  let args: Record<string, unknown>;
  try { args = JSON.parse(argumentos || "{}"); } catch { return "Erro: argumentos inválidos."; }
  try {
    const r = await mcp.callTool({ name: nome, arguments: args });
    const texto = (r.content as { type: string; text?: string }[]).map((c) => c.text ?? "").join("\n");
    return r.isError ? `Erro: ${texto}` : texto;
  } catch (e) {
    return `Erro: ${e instanceof Error ? e.message : "falha na ferramenta"}`;
  }
}

async function viaAnthropic(p: Pedido): Promise<Resposta> {
  const { tools } = await p.mcp.listTools();
  const m = modeloIA("anthropic");
  const comReserva = /opus-5|sonnet-5-5|fable/.test(m); // Haiku não aceita a troca automática em caso de recusa
  try {
    const r = await new Anthropic({ timeout: 60_000, maxRetries: 1 }).beta.messages.toolRunner({
      model: m, max_tokens: 8000, max_iterations: MAX_VOLTAS, output_config: { effort: "low" },
      ...(comReserva ? { betas: ["server-side-fallback-2026-07-01" as const], fallbacks: "default" as const } : {}),
      system: [{ type: "text", text: p.regras, cache_control: { type: "ephemeral" } }, { type: "text", text: p.contexto }],
      tools: mcpTools(tools, p.mcp as unknown as MCPClientLike),
      messages: p.falas.map((f): Anthropic.Beta.BetaMessageParam => f.de === "loja"
        ? { role: "assistant", content: f.texto }
        : {
            role: "user",
            content: f.imagem
              ? [{ type: "image", source: { type: "base64", media_type: "image/jpeg", data: f.imagem } }, { type: "text", text: f.texto }]
              : f.texto,
          }),
    });
    const texto = r.content.filter((x) => x.type === "text").map((x) => x.text).join("\n").trim();
    return { texto: r.stop_reason === "end_turn" ? texto || null : null, motivo: r.stop_reason ?? "" };
  } catch (e) {
    if (e instanceof Anthropic.APIError) {
      const passageiro = e instanceof Anthropic.RateLimitError || e instanceof Anthropic.InternalServerError || e instanceof Anthropic.APIConnectionError;
      throw new ErroIA(`Anthropic ${e.status ?? ""} ${e.message}`, passageiro);
    }
    throw e;
  }
}
