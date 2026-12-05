// Troca de provedor só por configuração: WHATSAPP_PROVEDOR = simulado | evolution | oficial

import { telefoneBR } from "../util";

/**
 * Modo de teste: com WHATSAPP_TESTE preenchido (números separados por vírgula), só esses contatos
 * recebem mensagens e são atendidos. Preenchido mas sem número válido, ninguém recebe: na dúvida, não envia.
 */
export const modoTeste = () => !!process.env.WHATSAPP_TESTE?.trim();

export function liberado(contato: string | null) {
  if (!modoTeste()) return true;
  const lista = process.env.WHATSAPP_TESTE!.split(",").map((n) => telefoneBR(n));
  return !!contato && lista.includes(contato);
}

export type Envio = {
  contato: string; texto: string; imagem: Buffer | null; modelo: string | null; parametros: string[]; janelaAberta: boolean;
};
export interface Provedor {
  nome: string;
  enviar(m: Envio): Promise<{ id: string | null }>;
  /** Baixa uma imagem recebida. `ref` é o id da mensagem (Evolution) ou da mídia (oficial). */
  baixarImagem(ref: string): Promise<Buffer | null>;
}

/** Erro que não adianta tentar de novo. */
export class ErroDefinitivo extends Error {}

const env = (k: string) => {
  const v = process.env[k];
  if (!v) throw new ErroDefinitivo(`Configure ${k} no .env`);
  return v;
};

async function chamar(url: string, init: RequestInit) {
  const r = await fetch(url, { ...init, signal: AbortSignal.timeout(30_000) });
  if (r.ok) return r;
  const msg = `HTTP ${r.status}: ${(await r.text()).slice(0, 300)}`;
  throw r.status >= 400 && r.status < 500 && r.status !== 429 ? new ErroDefinitivo(msg) : new Error(msg);
}

const postar = async (url: string, headers: Record<string, string>, body: unknown) =>
  (await chamar(url, { method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(body) })).json().catch(() => ({}));

const oculto = (contato: string) => (contato.startsWith("wa:") ? contato.slice(3) : null);

const simulado: Provedor = {
  nome: "simulado",
  async enviar(m) {
    console.log(`[whatsapp simulado] para ${m.contato}: ${m.imagem ? "[foto] " : ""}${m.texto}`);
    return { id: null };
  },
  async baixarImagem() { return null; },
};

const evo = (rota: string) => `${env("EVOLUTION_URL").replace(/\/$/, "")}/${rota}/${encodeURIComponent(env("EVOLUTION_INSTANCIA"))}`;

const evolution: Provedor = {
  nome: "evolution",
  async enviar(m) {
    const number = oculto(m.contato) ?? m.contato;
    const h = { apikey: env("EVOLUTION_APIKEY") };
    const r = m.imagem
      ? await postar(evo("message/sendMedia"), h, {
          number, mediatype: "image", mimetype: "image/jpeg", fileName: "foto.jpg", caption: m.texto, media: m.imagem.toString("base64"),
        })
      : await postar(evo("message/sendText"), h, { number, text: m.texto });
    return { id: r?.key?.id ?? null };
  },
  async baixarImagem(ref) {
    const r = await postar(evo("chat/getBase64FromMediaMessage"), { apikey: env("EVOLUTION_APIKEY") }, { message: { key: { id: ref } } });
    return typeof r?.base64 === "string" ? Buffer.from(r.base64, "base64") : null;
  },
};

const graph = (caminho: string) => `https://graph.facebook.com/${env("META_GRAPH_VERSAO")}/${caminho}`;
const portador = () => ({ Authorization: `Bearer ${env("META_TOKEN")}` });

const oficial: Provedor = {
  nome: "oficial",
  async enviar(m) {
    // Fora da janela de 24h a Meta só aceita modelo aprovado, e os nossos são de texto.
    if (!m.janelaAberta && !m.modelo) throw new ErroDefinitivo("Fora da janela de 24h só é possível enviar modelo aprovado");
    let corpo: object;
    if (!m.janelaAberta) {
      corpo = {
        type: "template",
        template: {
          name: m.modelo, language: { code: "pt_BR" },
          components: [{ type: "body", parameters: m.parametros.map((text) => ({ type: "text", text })) }],
        },
      };
    } else if (m.imagem) {
      const fd = new FormData();
      fd.set("messaging_product", "whatsapp");
      fd.set("type", "image/jpeg");
      fd.set("file", new Blob([new Uint8Array(m.imagem)], { type: "image/jpeg" }), "foto.jpg");
      const up = await (await chamar(graph(`${env("META_PHONE_ID")}/media`), { method: "POST", headers: portador(), body: fd })).json();
      corpo = { type: "image", image: { id: up.id, caption: m.texto } };
    } else {
      corpo = { type: "text", text: { body: m.texto } };
    }
    const id = oculto(m.contato);
    const r = await postar(graph(`${env("META_PHONE_ID")}/messages`), portador(), {
      messaging_product: "whatsapp", recipient_type: "individual", ...(id ? { recipient: id } : { to: m.contato }), ...corpo,
    });
    return { id: r?.messages?.[0]?.id ?? null };
  },
  async baixarImagem(ref) {
    const info = await (await chamar(graph(ref), { headers: portador() })).json();
    if (typeof info?.url !== "string" || !new URL(info.url).hostname.endsWith(".fbsbx.com")) return null; // o token só vai para a Meta
    return Buffer.from(await (await chamar(info.url, { headers: portador() })).arrayBuffer());
  },
};

export function provedor(): Provedor {
  const nome = process.env.WHATSAPP_PROVEDOR || "simulado";
  const p = { simulado, evolution, oficial }[nome];
  if (!p) throw new Error(`WHATSAPP_PROVEDOR inválido: ${nome}`);
  return p;
}
