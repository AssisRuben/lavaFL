import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { and, asc, desc, eq } from "drizzle-orm";
import { aplicarDesconto, conferirPix, enviarFotosCliente, estornar, gerarPix, remarcar, salvarVistoria } from "@/app/acoes";
import { AcaoForm } from "@/componentes/AcaoForm";
import { BotaoStatus } from "@/componentes/BotaoStatus";
import { Campo, EtiquetaStatus, Placa } from "@/componentes/basicos";
import { Copiar } from "@/componentes/Copiar";
import { EscolhaHorario } from "@/componentes/EscolhaHorario";
import { Atualizador } from "@/componentes/Atualizador";
import { BotaoFoto } from "@/componentes/Foto";
import { PixQr } from "@/componentes/PixQr";
import { Conversa } from "@/componentes/Conversa";
import { clientes, db, fotos, lancamentos, mensagens, ordemItens, ordens, veiculos, type Status } from "@/db";
import { exigir } from "@/lib/auth";
import { pixDisponivel } from "@/lib/cobrancas";
import { mpConfigurado } from "@/lib/mercadopago";
import { diasAbertos, servicosOpcoes } from "@/lib/consultas";
import { caixaAberto, cobrancaAberta, contatoDaOrdem, lerConfig, TRANSICOES, ultimoFechado } from "@/lib/ordens";
import { dataHora } from "@/lib/tempo";
import { duracao, FORMAS, formataTelefone, PORTES, reais } from "@/lib/util";
import { linkOrdem } from "@/lib/whatsapp/modelos";
import { EditarItens } from "./EditarItens";
import { Receber } from "./Receber";

export const metadata: Metadata = { title: "Ordem de serviço" };

const CHECKLIST = ["Objetos de valor retirados", "Vidros fechados e funcionando", "Rádio e painel ok", "Antena", "Tapetes", "Estepe e ferramentas"];
const NOMES: Record<Status, string> = {
  agendado: "", aguardando: "Voltar para a fila", lavando: "Lavando", acabamento: "Acabamento", pronto: "Pronto", entregue: "Entregar", cancelado: "Cancelar", faltou: "Não veio",
};
const ROTULO: Partial<Record<`${Status}>${Status}`, string>> = {
  "agendado>aguardando": "Chegou", "faltou>aguardando": "Chegou atrasado", "aguardando>lavando": "Iniciar lavagem", "acabamento>lavando": "Voltar para lavagem", "pronto>acabamento": "Voltar para acabamento",
};
const VOLTA = new Set(["lavando>aguardando", "acabamento>lavando", "pronto>acabamento", "agendado>faltou"]);

export default async function Ordem({ params }: PageProps<"/painel/os/[id]">) {
  const u = await exigir();
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id < 1 || id > 2147483647) notFound();
  const [l] = await db.select({ o: ordens, c: clientes, v: veiculos }).from(ordens)
    .innerJoin(clientes, eq(clientes.id, ordens.clienteId)).innerJoin(veiculos, eq(veiculos.id, ordens.veiculoId)).where(eq(ordens.id, id));
  if (!l) notFound();
  const { o, c, v } = l;
  const recepcao = u.papel !== "lavador";
  const [itens, imgs, lancs, caixa, cfg, cobranca, avisos] = await Promise.all([
    db.select().from(ordemItens).where(eq(ordemItens.ordemId, id)).orderBy(asc(ordemItens.id)),
    db.select().from(fotos).where(eq(fotos.ordemId, id)).orderBy(asc(fotos.id)),
    db.select().from(lancamentos).where(and(eq(lancamentos.ordemId, id), eq(lancamentos.tipo, "receita"))).orderBy(asc(lancamentos.id)),
    caixaAberto(), lerConfig(), cobrancaAberta(db, id),
    recepcao ? db.select().from(mensagens).where(eq(mensagens.ordemId, id)).orderBy(desc(mensagens.id)).limit(30) : [],
  ]);
  const contato = recepcao ? (await contatoDaOrdem(db, o)).contato : null;
  const anteriorCaixa = !caixa && recepcao ? (await ultimoFechado())?.contadoCents ?? undefined : undefined;
  const pago = lancs.filter((x) => !x.estornadoEm).reduce((s, x) => s + x.valorCents, 0);
  const aberto = o.totalCents - pago;
  const editavel = recepcao && !["entregue", "cancelado", "faltou"].includes(o.status);
  const noPatio = ["aguardando", "lavando", "acabamento", "pronto"].includes(o.status);
  const acoes = TRANSICOES[o.status].filter((s) => recepcao || !["cancelado", "faltou", "entregue"].includes(s));
  // Área do QR Code: aparece dentro do Receber quando a forma escolhida é Pix.
  const areaPix = recepcao && aberto > 0 && (noPatio || o.status === "entregue") && pixDisponivel(cfg) ? (
    <div className="space-y-3 rounded-xl border border-linha p-3">
      {cobranca?.status === "criando" ? <p role="status" className="rounded-lg bg-alerta-clara px-3 py-2">Preparando o Pix. O código aparece aqui em instantes.</p> : cobranca?.valorCents === aberto && <PixQr cobranca={cobranca} />}
      {cobranca?.provedor === "mercadopago" && (
        <>
          {cobranca.status === "ativa" && <p className="text-sm text-suave">A baixa é automática quando o cliente pagar.</p>}
          <AcaoForm acao={conferirPix} ocultos={{ id }}><button className="btn btn-leve btn-p">Conferir agora</button></AcaoForm>
        </>
      )}
      <AcaoForm acao={gerarPix} ocultos={{ id }} className="flex flex-wrap gap-2">
        {!cobranca && <button className="btn btn-leve">Gerar Pix</button>}
        <button name="enviar" value="1" className="btn">{cobranca?.valorCents === aberto ? "Enviar no WhatsApp" : "Gerar e enviar no WhatsApp"}</button>
      </AcaoForm>
    </div>
  ) : undefined;

  return (
    <div className="mx-auto max-w-5xl space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <Placa v={v.placa} />
        <div className="mr-auto">
          <h1>OS {o.id}</h1>
          <p className="text-suave">{[v.modelo || PORTES[o.porte], v.cor].filter(Boolean).join(", ")}</p>
        </div>
        <EtiquetaStatus s={o.status} />
      </div>

      <div className="flex flex-wrap items-start gap-2">
        {acoes.map((para) => {
          const chave = `${o.status}>${para}` as const;
          const fraco = VOLTA.has(chave) || (o.status === "lavando" && para === "acabamento");
          return (
            <BotaoStatus key={para} id={id} placa={v.placa} de={o.status} para={para} rotulo={ROTULO[chave] ?? NOMES[para]}
              botao={`btn ${para === "cancelado" ? "btn-perigo" : fraco ? "btn-leve" : ""}`}
              perguntar={para === "cancelado" ? "Motivo do cancelamento:" : undefined}
              confirmar={para === "entregue" && aberto > 0 ? `Faltam ${reais(aberto)}. Entregar mesmo assim?` : para === "faltou" ? "Marcar que o cliente não veio?" : undefined} />
          );
        })}
      </div>

      <div className="grid items-start gap-4 lg:grid-cols-2">
        <div className="space-y-4">
          <section className="cartao space-y-3">
            <h2>Serviços</h2>
            <table className="w-full">
              <tbody>
                {itens.map((i) => <tr key={i.id} className="first:border-0"><td>{i.descricao}</td><td className="num text-suave">{duracao(i.duracaoMin)}</td>{recepcao && <td className="num">{reais(i.precoCents)}</td>}</tr>)}
                {recepcao && o.descontoCents > 0 && <tr><td colSpan={2}>Desconto ({o.descontoMotivo})</td><td className="num">- {reais(o.descontoCents)}</td></tr>}
                {recepcao && <tr className="font-bold"><td colSpan={2}>Total</td><td className="num">{reais(o.totalCents)}</td></tr>}
              </tbody>
            </table>
            {editavel && (
              <>
                <details>
                  <summary className="font-semibold text-vermelho">Alterar serviços</summary>
                  <div className="pt-3"><EditarItens id={id} porteInicial={o.porte} idsIniciais={itens.map((i) => i.servicoId)} servicos={await servicosOpcoes()} /></div>
                </details>
                <details>
                  <summary className="font-semibold text-vermelho">Desconto</summary>
                  <AcaoForm acao={aplicarDesconto} ocultos={{ id }} className="flex flex-wrap items-end gap-3 pt-3">
                    <Campo rotulo="Valor" className="w-28"><input name="valor" inputMode="decimal" className="entrada" defaultValue={o.descontoCents ? (o.descontoCents / 100).toFixed(2).replace(".", ",") : ""} placeholder="0,00" /></Campo>
                    <Campo rotulo="Motivo" className="flex-1"><input name="motivo" className="entrada" defaultValue={o.descontoMotivo} /></Campo>
                    <button className="btn btn-leve">Aplicar</button>
                  </AcaoForm>
                </details>
              </>
            )}
          </section>

          {recepcao && !["cancelado", "faltou"].includes(o.status) && (
            <section className="cartao scroll-mt-28 space-y-3" id="pagamento">
              <h2>Pagamento</h2>
              {lancs.length > 0 && (
                <table className="w-full"><tbody>
                  {lancs.map((x) => (
                    <tr key={x.id} className="first:border-0">
                      <td className={x.estornadoEm ? "text-suave line-through" : ""}>{FORMAS[x.forma]} <span className="text-sm text-suave">{dataHora(x.criadoEm)}</span></td>
                      <td className={`num ${x.estornadoEm ? "text-suave line-through" : ""}`}>{reais(x.valorCents)}</td>
                      <td className="num">{u.papel === "dono" && !x.estornadoEm && (x.cobrancaId || x.caixaId === caixa?.id) &&
                        <AcaoForm acao={estornar} ocultos={{ lancamentoId: x.id }} confirmar={x.cobrancaId ? "O Pix será devolvido ao cliente pelo Mercado Pago. Continuar?" : undefined} perguntar="Motivo do estorno:" silencioso><button className="text-sm font-semibold text-perigo">Estornar</button></AcaoForm>}</td>
                    </tr>
                  ))}
                </tbody></table>
              )}
              {aberto <= 0 ? <p className="font-semibold text-ok">Pago</p> : (
                <Receber id={id} aberto={aberto} caixa={!!caixa} anteriorCaixa={anteriorCaixa} pix={areaPix} inicial={cobranca ? "pix" : undefined}
                  automatico={cobranca ? cobranca.provedor === "mercadopago" : mpConfigurado()} />
              )}
              {aberto > 0 && u.papel === "dono" && !pixDisponivel(cfg) && <p className="text-sm text-suave">Para cobrar com QR Code, configure o Mercado Pago no servidor ou cadastre a chave Pix em Configurações, Loja.</p>}
              {cobranca?.provedor === "mercadopago" && <Atualizador segundos={5} />}
            </section>
          )}
        </div>

        <div className="space-y-4">
          <section className="cartao space-y-2">
            <h2>Atendimento</h2>
            {recepcao
              ? <p><Link href={`/painel/clientes/${c.id}`} className="font-semibold text-vermelho underline">{c.nome}</Link> {formataTelefone(c.telefone)}</p>
              : <p>{c.nome.split(" ")[0]}</p>}
            {c.obs && recepcao && <p className="text-sm">{c.obs}</p>}
            {o.obs && <p className="rounded bg-alerta-clara px-2 py-1">{o.obs}</p>}
            <ul className="text-sm text-suave">
              <li>Previsto: {dataHora(o.inicioPrevisto)}{o.confirmadoEm && " (confirmado)"}</li>
              {o.checkinEm && <li>Chegou: {dataHora(o.checkinEm)}</li>}
              {o.inicioEm && <li>Início: {dataHora(o.inicioEm)}</li>}
              {o.prontoEm && <li>Pronto: {dataHora(o.prontoEm)}</li>}
              {o.entregueEm && <li>Entregue: {dataHora(o.entregueEm)}</li>}
              {o.canceladoEm && <li>Cancelado: {dataHora(o.canceladoEm)} ({o.canceladoMotivo})</li>}
              {o.nota && <li>Avaliação: {o.nota} de 5 {o.notaTexto}</li>}
            </ul>
            {recepcao && <Copiar texto={linkOrdem(o.token)} rotulo="Copiar link do cliente" />}
          </section>

          {recepcao && (
            <section className="cartao space-y-3">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2>Avisos ao cliente</h2>
                {contato && <Link href={`/painel/whatsapp?c=${encodeURIComponent(contato)}`} className="text-sm font-semibold text-vermelho underline">Abrir conversa</Link>}
              </div>
              {!contato
                ? <p className="rounded-lg bg-alerta-clara px-3 py-2 text-sm">Cliente sem WhatsApp: os avisos não são enviados. Cadastre o telefone em <Link href={`/painel/clientes/${c.id}`} className="font-semibold underline">dados do cliente</Link>.</p>
                : avisos.length ? <Conversa msgs={avisos} /> : <p className="text-sm text-suave">Nenhum aviso ainda.</p>}
            </section>
          )}

          {recepcao && o.status === "agendado" && (
            <details className="cartao">
              <summary className="font-bold">Remarcar</summary>
              <AcaoForm acao={remarcar} ocultos={{ id }} className="grid grid-cols-1 gap-3 pt-3">
                <EscolhaHorario dias={await diasAbertos(30)} ordemId={id} />
                <button className="btn">Salvar novo horário</button>
              </AcaoForm>
            </details>
          )}

          {(noPatio || o.vistoria || imgs.length > 0) && (
            <section className="cartao space-y-3">
              <h2>Vistoria</h2>
              {o.vistoria && <p className="text-sm text-suave">Por {o.vistoria.feitaPor}, {dataHora(new Date(o.vistoria.feitaEm))}</p>}
              {noPatio ? (
                <AcaoForm acao={salvarVistoria} ocultos={{ id }} className="grid grid-cols-1 gap-3">
                  <div className="grid gap-2 sm:grid-cols-2">
                    {CHECKLIST.map((i) => <label key={i} className="opcao py-2 text-sm"><input type="checkbox" name="itens" value={i} defaultChecked={o.vistoria?.itens.includes(i)} />{i}</label>)}
                  </div>
                  <Campo rotulo="Avarias já existentes"><textarea name="avarias" className="entrada" rows={2} defaultValue={o.vistoria?.avarias} placeholder="Risco na porta direita, roda ralada…" /></Campo>
                  <button className="btn btn-leve">Salvar vistoria</button>
                </AcaoForm>
              ) : o.vistoria && <><p className="text-sm">{o.vistoria.itens.join(", ") || "Nenhum item marcado"}</p><p>{o.vistoria.avarias || "Sem avarias anotadas"}</p></>}
              {(noPatio || o.status === "entregue") && <div className="flex flex-wrap gap-2"><BotaoFoto ordemId={id} tipo="entrada" rotulo="Foto da entrada" /><BotaoFoto ordemId={id} tipo="saida" rotulo="Foto da saída" /></div>}
              {recepcao && imgs.length > 0 && <AcaoForm acao={enviarFotosCliente} ocultos={{ id }}><button className="btn btn-leve btn-p">Enviar fotos no WhatsApp</button></AcaoForm>}
              {(["entrada", "saida"] as const).map((t) => {
                const fs = imgs.filter((f) => f.tipo === t);
                return fs.length > 0 && (
                  <div key={t}>
                    <p className="mb-1 text-sm font-semibold">{t === "entrada" ? "Entrada" : "Saída"}</p>
                    <div className="grid grid-cols-4 gap-2">
                      {fs.map((f) => (
                        <a key={f.id} href={`/api/fotos/${f.id}`} target="_blank">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={`/api/fotos/${f.id}`} alt={`Foto de ${t}`} loading="lazy" className="aspect-square w-full rounded-lg object-cover" />
                        </a>
                      ))}
                    </div>
                  </div>
                );
              })}
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
