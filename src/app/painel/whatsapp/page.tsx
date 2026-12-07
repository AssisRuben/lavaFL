import type { Metadata } from "next";
import Link from "next/link";
import { and, count, desc, eq, inArray, sql } from "drizzle-orm";
import { encerrarConversa, reenviarMensagem, responderConversa } from "@/app/acoes";
import { AcaoForm } from "@/componentes/AcaoForm";
import { Atualizador } from "@/componentes/Atualizador";
import { AtivarAlertas } from "@/componentes/Chamados";
import { Vazio } from "@/componentes/basicos";
import { Conversa } from "@/componentes/Conversa";
import { clientes, conhecimento, conversas, db, mensagens } from "@/db";
import { iaConfigurada } from "@/lib/agente";
import { exigir } from "@/lib/auth";
import { nomeDoContato } from "@/lib/contatos";
import { dataHora } from "@/lib/tempo";
import { provedor } from "@/lib/whatsapp/provedores";

export const metadata: Metadata = { title: "WhatsApp" };

export default async function WhatsApp({ searchParams }: PageProps<"/painel/whatsapp">) {
  const u = await exigir("dono", "caixa");
  const q = (await searchParams).c;
  const contato = typeof q === "string" && q.length <= 120 ? q : null;
  const [lista, msgs, erros, [{ duvidas }]] = await Promise.all([
    db.select({ c: conversas, cliente: clientes.nome, clienteId: clientes.id }).from(conversas)
      .leftJoin(clientes, sql`${clientes.telefone} = ${conversas.contato} or ${clientes.id} = ${conversas.clienteId}`)
      .orderBy(desc(conversas.aguardandoHumano), desc(conversas.ultimaEm)).limit(60),
    contato ? db.select().from(mensagens).where(eq(mensagens.contato, contato)).orderBy(desc(mensagens.id)).limit(80) : [],
    db.select().from(mensagens).where(and(eq(mensagens.direcao, "saida"), inArray(mensagens.status, ["erro"]))).orderBy(desc(mensagens.id)).limit(5),
    db.select({ duvidas: count() }).from(conhecimento).where(eq(conhecimento.resposta, "")),
  ]);
  const atual = lista.find((l) => l.c.contato === contato);
  const pausado = atual?.c.botPausadoAte && atual.c.botPausadoAte > new Date();
  const simulado = provedor().nome === "simulado";
  return (
    <div className="space-y-4">
      <Atualizador segundos={5} />
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="mr-auto">WhatsApp</h1>
        <AtivarAlertas />
        <Link href="/painel/conhecimento" className="btn btn-leve btn-p">
          Base de conhecimento{duvidas > 0 && <span className="etiqueta ml-2 bg-brasa text-tinta">{duvidas} sem resposta</span>}
        </Link>
        {simulado && u.papel === "dono" && <Link href="/painel/simulador" className="btn btn-destaque btn-p">Abrir simulador</Link>}
      </div>
      {simulado && <p className="rounded-lg bg-alerta-clara px-3 py-2">Modo simulado: as mensagens ficam registradas aqui, mas nada é enviado ao cliente.</p>}
      {!iaConfigurada() && <p className="rounded-lg bg-alerta-clara px-3 py-2">O agente está sem chave (OPENAI_API_KEY): envia só o link de acesso e chama a equipe.</p>}
      {erros.length > 0 && !contato && (
        <section className="cartao">
          <h2 className="text-perigo">Mensagens não enviadas</h2>
          <table className="mt-2 w-full"><tbody>{erros.map((m) => (
            <tr key={m.id} className="first:border-0"><td className="whitespace-nowrap">{nomeDoContato(m.contato)}</td><td><p className="line-clamp-2">{m.texto}</p><p className="break-all text-sm text-perigo">{m.erro}</p></td>
              <td><AcaoForm acao={reenviarMensagem} ocultos={{ id: m.id }} silencioso><button className="btn btn-leve btn-p">Reenviar</button></AcaoForm></td></tr>
          ))}</tbody></table>
        </section>
      )}
      <div className="grid items-start gap-4 lg:grid-cols-[20rem_1fr]">
        <nav className={`cartao p-2 ${contato ? "hidden lg:block" : ""}`} aria-label="Conversas">
          {!lista.length && <div className="px-2"><Vazio>As conversas aparecem aqui.</Vazio></div>}
          {lista.map(({ c, cliente }) => (
            <Link key={c.contato} href={`?c=${encodeURIComponent(c.contato)}`} className={`block rounded-lg px-3 py-2 ${c.contato === contato ? "bg-vermelho-claro" : "hover:bg-nevoa"}`}>
              <span className="flex justify-between gap-2 font-semibold">{cliente ?? (c.nome || nomeDoContato(c.contato))}{c.aguardandoHumano && <span className="etiqueta bg-brasa text-tinta">Responder</span>}</span>
              <span className="block text-sm text-suave">{c.aguardandoHumano && c.motivoHumano ? c.motivoHumano : dataHora(c.ultimaEm)}</span>
            </Link>
          ))}
        </nav>
        {contato && (
          <section className="cartao space-y-3">
            <div className="flex flex-wrap items-center gap-3">
              <Link href="/painel/whatsapp" className="btn btn-leve btn-p lg:hidden">Conversas</Link>
              <h2 className="mr-auto">
                {atual?.clienteId ? <Link href={`/painel/clientes/${atual.clienteId}`} className="underline">{atual.cliente}</Link> : atual?.c.nome} <span className="font-normal text-suave">{nomeDoContato(contato)}</span>
              </h2>
              {(pausado || atual?.c.aguardandoHumano) && <AcaoForm acao={encerrarConversa} ocultos={{ contato }} silencioso><button className="btn btn-leve btn-p">Encerrar e religar agente</button></AcaoForm>}
            </div>
            {atual?.c.aguardandoHumano && atual.c.motivoHumano && <p className="rounded-lg bg-alerta-clara px-3 py-2">{atual.c.motivoHumano}</p>}
            <Conversa msgs={msgs} />
            <AcaoForm acao={responderConversa} ocultos={{ contato }} limpar silencioso className="flex flex-wrap items-end gap-2">
              <textarea name="texto" className="entrada flex-1" rows={2} placeholder="Escreva a resposta" aria-label="Resposta" required maxLength={2000} />
              <button className="btn">Enviar</button>
            </AcaoForm>
          </section>
        )}
      </div>
    </div>
  );
}
