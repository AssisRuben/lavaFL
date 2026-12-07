import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { asc, eq } from "drizzle-orm";
import { AcaoForm } from "@/componentes/AcaoForm";
import { Atualizador } from "@/componentes/Atualizador";
import { Campo, EtiquetaStatus, Placa } from "@/componentes/basicos";
import { Topo } from "@/componentes/Marca";
import { PixCliente } from "@/componentes/PixQr";
import { Progresso } from "@/componentes/Progresso";
import { EscolhaHorario } from "@/componentes/EscolhaHorario";
import { clientes, db, fotos, ordemItens, ordens, veiculos } from "@/db";
import { visitante } from "@/lib/clienteAuth";
import { pixDisponivel } from "@/lib/cobrancas";
import { diasAbertos } from "@/lib/consultas";
import { cobrancaAberta, fimPrevisto, lerConfig, pagoDe } from "@/lib/ordens";
import { dataHora } from "@/lib/tempo";
import { reais } from "@/lib/util";
import { avaliarSite, cancelarSite, pixSite } from "../../acoes";
import { remarcarMinha } from "../../minha/acoes";

export const metadata: Metadata = { title: "Seu atendimento" };

const FRASES = {
  agendado: "Seu horário está marcado.", aguardando: "Seu carro está na fila.", lavando: "Seu carro está sendo lavado.",
  acabamento: "Seu carro está no acabamento.", pronto: "Seu carro está pronto para retirada.", entregue: "Atendimento concluído. Obrigado!",
  cancelado: "Este horário foi cancelado.", faltou: "Não encontramos você no horário marcado.",
} as const;

export default async function Acompanhar({ params }: PageProps<"/o/[token]">) {
  const { token } = await params;
  if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(token)) notFound();
  const [l] = await db.select({ o: ordens, placa: veiculos.placa, nome: clientes.nome }).from(ordens)
    .innerJoin(veiculos, eq(veiculos.id, ordens.veiculoId)).innerJoin(clientes, eq(clientes.id, ordens.clienteId)).where(eq(ordens.token, token));
  if (!l) notFound();
  const { o } = l;
  const [cfg, itens, pago, imgs, cobranca, v] = await Promise.all([
    lerConfig(), db.select().from(ordemItens).where(eq(ordemItens.ordemId, o.id)).orderBy(ordemItens.id), pagoDe(db, o.id),
    db.select({ id: fotos.id, tipo: fotos.tipo }).from(fotos).where(eq(fotos.ordemId, o.id)).orderBy(asc(fotos.id)), cobrancaAberta(db, o.id), visitante(),
  ]);
  const aberto = o.totalCents - pago;
  const meu = v?.cliente?.id === o.clienteId;
  const andamento = ["agendado", "aguardando", "lavando", "acabamento", "pronto"].includes(o.status);
  return (
    <>
      <Topo nome={cfg.nome} largura="max-w-lg" acao={meu && <a href="/minha" className="font-semibold text-vermelho">Minha área</a>}>
      <div className="flex items-start justify-between gap-4">
        <h1>{FRASES[o.status]}</h1>
        <Placa v={l.placa} />
      </div>
      </Topo>
      <main className="mx-auto max-w-lg space-y-4 px-4 pb-8">
      {(andamento || cobranca) && <Atualizador segundos={cobranca && aberto > 0 ? 5 : 30} />}
      {andamento && o.status !== "agendado" ? <Progresso status={o.status} /> : <EtiquetaStatus s={o.status} />}
      {o.status === "agendado" && <p className="text-lg font-semibold">{dataHora(o.inicioPrevisto)}{o.confirmadoEm && " (confirmado)"}</p>}
      {["aguardando", "lavando", "acabamento"].includes(o.status) && <p className="text-lg">Previsão: <b>{fimPrevisto(o)}</b></p>}
      {cfg.endereco && andamento && <p className="text-suave">{cfg.endereco}</p>}

      <section className="cartao">
        <table className="w-full">
          <tbody>
            {itens.map((i) => <tr key={i.id} className="first:border-0"><td>{i.descricao}</td><td className="num">{reais(i.precoCents)}</td></tr>)}
            {o.descontoCents > 0 && <tr><td>Desconto</td><td className="num">- {reais(o.descontoCents)}</td></tr>}
            <tr className="font-bold"><td>Total</td><td className="num">{reais(o.totalCents)}</td></tr>
            {pago > 0 && <tr className={aberto <= 0 ? "font-bold text-ok" : ""}><td>{aberto <= 0 ? "Pago" : "Já pago"}</td><td className="num">{reais(pago)}</td></tr>}
          </tbody>
        </table>
      </section>

      {aberto > 0 && ["aguardando", "lavando", "acabamento", "pronto", "entregue"].includes(o.status) && (
        <section className="cartao space-y-3" aria-labelledby="pagamento">
          <div className="flex items-baseline justify-between gap-3">
            <h2 id="pagamento">Pagamento</h2>
            <p className="text-lg"><span className="text-suave">{pago > 0 ? "Falta" : "Valor"}</span> <b className="tabular-nums">{reais(aberto)}</b></p>
          </div>
          {!pixDisponivel(cfg) ? <p className="text-suave">{o.status === "entregue" ? "Combine o pagamento com a loja." : "O pagamento é feito na retirada do carro."}</p>
            : cobranca?.status === "criando" ? <p role="status">Preparando o seu Pix. O código aparece aqui em instantes.</p>
            : cobranca?.valorCents === aberto ? (
              <>
                <PixCliente cobranca={cobranca} />
                <p className="text-sm text-suave">{cobranca.provedor === "mercadopago" ? "Assim que você pagar, esta página confirma sozinha." : "Depois de pagar, a loja confere e confirma."}</p>
              </>
            ) : (
              <>
                <p className="text-suave">Pague agora pelo celular e retire o carro sem esperar no caixa.</p>
                <AcaoForm acao={pixSite} ocultos={{ token }} silencioso><button className="btn btn-destaque w-full">Gerar código Pix</button></AcaoForm>
              </>
            )}
        </section>
      )}

      {(imgs.length > 0 || o.vistoria) && (
        <section className="cartao space-y-3">
          <h2>Vistoria e fotos</h2>
          {o.vistoria && <p>Avarias anotadas na entrada: {o.vistoria.avarias || "nenhuma"}</p>}
          {(["entrada", "saida"] as const).map((t) => imgs.some((f) => f.tipo === t) && (
            <div key={t}>
              <p className="mb-1 text-sm font-semibold">{t === "entrada" ? "Na chegada" : "Depois da lavagem"}</p>
              <div className="grid grid-cols-3 gap-2">
                {imgs.filter((f) => f.tipo === t).map((f) => (
                  <a key={f.id} href={`/api/fotos/${f.id}?o=${token}`} target="_blank">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={`/api/fotos/${f.id}?o=${token}`} alt={t === "entrada" ? "Foto da chegada" : "Foto depois da lavagem"} loading="lazy" className="aspect-square w-full rounded-lg object-cover" />
                  </a>
                ))}
              </div>
            </div>
          ))}
        </section>
      )}

      {o.status === "agendado" && (
        <div className="flex flex-wrap items-center gap-3">
          <AcaoForm acao={cancelarSite} ocultos={{ token }} confirmar="Cancelar este horário?"><button className="btn btn-perigo">Cancelar horário</button></AcaoForm>
        </div>
      )}
      {o.status === "agendado" && (meu ? (
        <details className="cartao">
          <summary className="font-bold">Mudar horário</summary>
          <AcaoForm acao={remarcarMinha} ocultos={{ id: o.id }} className="grid grid-cols-1 gap-3 pt-3">
            <EscolhaHorario dias={await diasAbertos()} ordemId={o.id} />
            <button className="btn">Salvar novo horário</button>
          </AcaoForm>
        </details>
      ) : <p className="text-sm text-suave">Para mudar o horário, responda no WhatsApp.</p>)}
      {["cancelado", "faltou"].includes(o.status) && <a href="/agendar" className="btn">Agendar de novo</a>}

      {o.status === "entregue" && (o.nota
        ? <p className="cartao">Você deu nota {o.nota} de 5. Obrigado!</p>
        : (
          <AcaoForm acao={avaliarSite} ocultos={{ token }} className="cartao grid grid-cols-1 gap-3">
            <h2>Como foi a lavagem?</h2>
            <div className="flex gap-2" role="radiogroup" aria-label="Nota de 1 a 5">
              {[1, 2, 3, 4, 5].map((n) => (
                <label key={n} className="opcao flex-1 justify-center font-bold"><input type="radio" name="nota" value={n} required className="sr-only" />{n}</label>
              ))}
            </div>
            <p className="flex justify-between text-sm text-suave"><span>Ruim</span><span>Ótima</span></p>
            <Campo rotulo="Comentário (opcional)"><textarea name="texto" className="entrada" rows={2} maxLength={500} /></Campo>
            <button className="btn">Enviar avaliação</button>
          </AcaoForm>
        ))}
      </main>
    </>
  );
}
