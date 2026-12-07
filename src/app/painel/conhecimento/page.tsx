import type { Metadata } from "next";
import Link from "next/link";
import { excluirConhecimento, salvarConhecimento } from "@/app/acoes";
import { AcaoForm } from "@/componentes/AcaoForm";
import { Campo, Vazio } from "@/componentes/basicos";
import { iaConfigurada } from "@/lib/agente";
import { exigir } from "@/lib/auth";
import { buscarConhecimento, listarConhecimento } from "@/lib/conhecimento";
import { lerConfig } from "@/lib/ordens";
import { dataHora } from "@/lib/tempo";

export const metadata: Metadata = { title: "Base de conhecimento" };

type Item = { id: number; pergunta: string; resposta: string };

/** Pergunta e resposta juntas: serve para responder uma dúvida, criar uma nova ou corrigir uma existente. */
function Formulario({ item, botao }: { item?: Item; botao: string }) {
  return (
    <AcaoForm acao={salvarConhecimento} ocultos={item ? { id: item.id } : {}} limpar={!item} className="grid grid-cols-1 gap-3">
      <Campo rotulo="Pergunta"><input name="pergunta" className="entrada" defaultValue={item?.pergunta} maxLength={300} required placeholder="Ex.: Vocês lavam motor?" /></Campo>
      <Campo rotulo="Resposta">
        <textarea name="resposta" className="entrada" rows={3} defaultValue={item?.resposta} maxLength={2000} required
          placeholder="Ex.: Lavamos sim, com produto próprio e sem jato forte nas partes elétricas. É bom trazer o carro com o motor frio." />
      </Campo>
      <div><button className="btn">{botao}</button></div>
    </AcaoForm>
  );
}

export default async function Conhecimento({ searchParams }: PageProps<"/painel/conhecimento">) {
  await exigir("dono", "caixa");
  const q = (await searchParams).teste;
  const teste = typeof q === "string" ? q.trim().slice(0, 300) : "";
  const [{ pendentes, respostas }, cfg, achados] = await Promise.all([listarConhecimento(), lerConfig(), teste ? buscarConhecimento(teste) : []]);
  const agente = cfg.agenteNome;

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <div>
        <h1>Base de conhecimento</h1>
        <p className="text-suave">
          Quando o cliente pergunta no WhatsApp algo que não está nos preços, horários ou no atendimento dele, {agente} procura aqui e responde com base no que você escreveu.
          Se não achar, diz que vai confirmar, chama a equipe e a dúvida aparece abaixo para você responder uma vez só.
        </p>
      </div>
      {!iaConfigurada() && <p className="rounded-lg bg-alerta-clara px-3 py-2">O agente está sem chave (OPENAI_API_KEY): por enquanto ele não lê esta base. Você já pode ir preenchendo.</p>}

      <section className="cartao space-y-3" aria-labelledby="pendentes">
        <h2 id="pendentes">Dúvidas de clientes sem resposta {pendentes.length > 0 && <span className="etiqueta bg-brasa text-tinta">{pendentes.length}</span>}</h2>
        {!pendentes.length ? <Vazio>Nenhuma por enquanto. As perguntas que {agente} não souber responder aparecem aqui.</Vazio> : pendentes.map((p) => (
          <div key={p.id} className="space-y-2 rounded-xl border border-linha p-3">
            <p className="text-sm text-suave">{p.vezes > 1 ? `Perguntaram ${p.vezes} vezes` : "Perguntaram 1 vez"}, a última em {dataHora(p.atualizadoEm)}</p>
            <Formulario item={p} botao="Salvar resposta" />
            <AcaoForm acao={excluirConhecimento} ocultos={{ id: p.id }} silencioso><button className="text-sm font-semibold text-suave underline">Descartar, não é dúvida sobre a loja</button></AcaoForm>
          </div>
        ))}
      </section>

      <section className="cartao space-y-3" aria-labelledby="nova">
        <h2 id="nova">Nova resposta</h2>
        <p className="text-sm text-suave">Uma pergunta por vez, do jeito que o cliente perguntaria. Preços e horários não precisam: {agente} já consulta a tabela de serviços e a agenda.</p>
        <Formulario botao="Adicionar" />
      </section>

      <section className="cartao space-y-3" aria-labelledby="testar">
        <h2 id="testar">Testar uma pergunta</h2>
        <form className="flex flex-wrap gap-2">
          <input name="teste" defaultValue={teste} className="entrada flex-1" placeholder="Ex.: dá pra esperar aí?" aria-label="Pergunta de teste" />
          <button className="btn btn-leve">Ver o que {agente} encontra</button>
        </form>
        {teste && (achados.length ? (
          <ol className="list-inside list-decimal space-y-2">
            {achados.map((a) => <li key={a.id}><b>{a.pergunta}</b> <span className="text-suave">{a.resposta}</span></li>)}
          </ol>
        ) : <p className="rounded-lg bg-alerta-clara px-3 py-2">Nada encontrado. Nesse caso {agente} chama a equipe e a dúvida vem para a lista acima.</p>)}
        {teste && achados.length > 0 && <p className="text-sm text-suave">{agente} lê estas respostas e só usa a que de fato responde à pergunta.</p>}
      </section>

      <section className="cartao space-y-2" aria-labelledby="respostas">
        <h2 id="respostas">Respostas cadastradas ({respostas.length})</h2>
        {!respostas.length ? <Vazio>Nenhuma ainda.</Vazio> : respostas.map((r) => (
          <details key={r.id} className="rounded-xl border border-linha px-3 py-2">
            <summary className="cursor-pointer font-semibold">{r.pergunta}</summary>
            <div className="space-y-2 pt-3">
              <Formulario item={r} botao="Salvar alteração" />
              <AcaoForm acao={excluirConhecimento} ocultos={{ id: r.id }} confirmar="Remover esta resposta? O agente deixa de usá-la." silencioso>
                <button className="btn btn-perigo btn-p">Remover</button>
              </AcaoForm>
            </div>
          </details>
        ))}
      </section>

      <p className="text-sm text-suave">Para recados gerais ao agente (tom, o que nunca prometer), use as <Link href="/painel/config" className="underline">orientações em Configurações</Link>.</p>
    </div>
  );
}
