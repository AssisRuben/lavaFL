import type { Metadata } from "next";
import { desc, eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import { simularMensagem } from "@/app/acoes";
import { AcaoForm } from "@/componentes/AcaoForm";
import { Atualizador } from "@/componentes/Atualizador";
import { Campo, Vazio } from "@/componentes/basicos";
import { Conversa } from "@/componentes/Conversa";
import { conversas, db, mensagens } from "@/db";
import { iaConfigurada } from "@/lib/agente";
import { exigir } from "@/lib/auth";
import { provedor } from "@/lib/whatsapp/provedores";
import { telefoneBR } from "@/lib/util";

export const metadata: Metadata = { title: "Simulador" };

export default async function Simulador({ searchParams }: PageProps<"/painel/simulador">) {
  await exigir("dono");
  if (provedor().nome !== "simulado") redirect("/painel/whatsapp");
  const q = await searchParams;
  const oculto = q.oculto === "1";
  const numero = typeof q.numero === "string" && q.numero ? q.numero : "(11) 90000-0001";
  const nome = typeof q.nome === "string" && q.nome ? q.nome.slice(0, 60) : "Maria Teste";
  const tel = telefoneBR(numero);
  const contato = oculto ? "wa:SIMULADOR" : tel;
  const [msgs, [conv]] = contato
    ? await Promise.all([db.select().from(mensagens).where(eq(mensagens.contato, contato)).orderBy(desc(mensagens.id)).limit(60), db.select().from(conversas).where(eq(conversas.contato, contato))])
    : [[], []];
  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <Atualizador segundos={2} />
      <h1>Simulador do WhatsApp</h1>
      <p className="text-suave">Faça o papel do cliente. Nada sai para o WhatsApp de verdade.</p>
      {!iaConfigurada() && <p className="rounded-lg bg-alerta-clara px-3 py-2">Agente sem chave: defina OPENAI_API_KEY no .env. Por enquanto ele só envia o link e chama a equipe.</p>}
      <form className="cartao flex flex-wrap items-end gap-3">
        <Campo rotulo="Número do cliente" className="flex-1"><input name="numero" className="entrada" defaultValue={numero} key={numero} /></Campo>
        <Campo rotulo="Nome no perfil" className="flex-1"><input name="nome" className="entrada" defaultValue={nome} key={nome} /></Campo>
        <label className="opcao"><input type="checkbox" name="oculto" value="1" defaultChecked={oculto} />Número oculto</label>
        <button className="btn btn-leve">Trocar</button>
      </form>
      {!contato ? <p className="text-perigo">Número inválido. Inclua o DDD.</p> : (
        <section className="cartao space-y-3">
          {conv?.aguardandoHumano && <p className="text-sm font-semibold text-perigo">Esperando a equipe{conv.motivoHumano && `: ${conv.motivoHumano}`}</p>}
          {!msgs.length && <Vazio>Mande um &quot;oi&quot; para começar.</Vazio>}
          <Conversa msgs={msgs} cliente />
          {conv?.responderEm && <p className="text-sm text-suave">digitando…</p>}
          <AcaoForm acao={simularMensagem} ocultos={{ contato, nome }} limpar silencioso className="flex flex-wrap items-end gap-2">
            <textarea name="texto" className="entrada flex-1" rows={2} aria-label="Mensagem do cliente" placeholder="Mensagem do cliente" required maxLength={2000} />
            <button className="btn">Enviar</button>
          </AcaoForm>
        </section>
      )}
    </div>
  );
}
