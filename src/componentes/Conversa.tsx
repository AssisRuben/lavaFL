import { Fragment } from "react";
import { reenviarMensagem } from "@/app/acoes";
import { mensagens } from "@/db";
import { mascararLink } from "@/lib/contatos";
import { dataHora } from "@/lib/tempo";
import { AcaoForm } from "./AcaoForm";

const SITUACAO = { fila: "na fila", enviando: "enviando", enviada: "enviada", simulada: "simulada", erro: "não enviada", expirada: "expirada", recebida: "" } as const;
const AUTOR = { cliente: "", sistema: "automática", agente: "agente", equipe: "equipe" } as const;

const comLinks = (t: string) => t.split(/(https?:\/\/[^\s]+)/).map((p, i) =>
  i % 2 ? <a key={i} href={p} target="_blank" rel="noreferrer" className="break-all font-semibold text-vermelho underline">{p}</a> : <Fragment key={i}>{p}</Fragment>);

/** Mensagens mais novas primeiro. `cliente` mostra do ponto de vista de quem está com o celular. */
export function Conversa({ msgs, cliente }: { msgs: (typeof mensagens.$inferSelect)[]; cliente?: boolean }) {
  return (
    <ol className="flex max-h-[60dvh] flex-col-reverse gap-2 overflow-y-auto">
      {msgs.map((m) => (
        <li key={m.id} className={`max-w-[85%] rounded-xl px-3 py-2 ${(m.direcao === "saida") !== !!cliente ? "self-end bg-vermelho-claro" : "self-start bg-nevoa"}`}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {m.midia && <a href={`/api/midia/${m.id}`} target="_blank"><img src={`/api/midia/${m.id}`} alt="Foto da conversa" className="mb-1 max-h-48 rounded-lg" /></a>}
          <p className="whitespace-pre-wrap break-words">{comLinks(cliente ? m.texto : mascararLink(m.texto))}</p>
          <p className="text-xs text-suave">{[dataHora(m.criadoEm), AUTOR[m.autor], SITUACAO[m.status]].filter(Boolean).join(", ")}</p>
          {!cliente && (m.status === "erro" || m.status === "expirada") && <AcaoForm acao={reenviarMensagem} ocultos={{ id: m.id }} silencioso><button className="text-sm font-semibold text-perigo">Reenviar</button></AcaoForm>}
        </li>
      ))}
    </ol>
  );
}
