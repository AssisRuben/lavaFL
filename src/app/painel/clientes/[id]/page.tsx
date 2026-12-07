import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { desc, eq } from "drizzle-orm";
import { derrubarAcesso, salvarCliente, salvarVeiculo } from "@/app/acoes";
import { AcaoForm } from "@/componentes/AcaoForm";
import { Campo, EtiquetaStatus, Placa, Vazio } from "@/componentes/basicos";
import { clientes, db, ordens, veiculos } from "@/db";
import { exigir } from "@/lib/auth";
import { resumoItens, somaPaga } from "@/lib/consultas";
import { dataHora } from "@/lib/tempo";
import { formataTelefone, PORTES, reais } from "@/lib/util";

export const metadata: Metadata = { title: "Cliente" };

export default async function Cliente({ params }: PageProps<"/painel/clientes/[id]">) {
  await exigir("dono", "caixa");
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id < 1 || id > 2147483647) notFound();
  const [c] = await db.select().from(clientes).where(eq(clientes.id, id));
  if (!c) notFound();
  const [vs, os] = await Promise.all([
    db.select().from(veiculos).where(eq(veiculos.clienteId, id)),
    db.select({ o: ordens, placa: veiculos.placa, itens: resumoItens, pago: somaPaga }).from(ordens).innerJoin(veiculos, eq(veiculos.id, ordens.veiculoId))
      .where(eq(ordens.clienteId, id)).orderBy(desc(ordens.inicioPrevisto)).limit(100),
  ]);
  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <h1>{c.nome}</h1>
      <AcaoForm acao={salvarCliente} ocultos={{ id }} className="cartao grid gap-3 sm:grid-cols-2">
        <Campo rotulo="Nome"><input name="nome" className="entrada" defaultValue={c.nome} required /></Campo>
        <Campo rotulo="WhatsApp"><input name="telefone" className="entrada" inputMode="tel" defaultValue={formataTelefone(c.telefone)} /></Campo>
        <Campo rotulo="Observações da equipe" className="sm:col-span-2"><textarea name="obs" className="entrada" rows={2} defaultValue={c.obs} /></Campo>
        <div><button className="btn btn-leve">Salvar</button></div>
      </AcaoForm>
      <div className="flex flex-wrap items-center gap-3 text-sm text-suave">
        {c.telefoneInformado && <span>Telefone informado, não confirmado: {formataTelefone(c.telefoneInformado)}</span>}
        <span>{c.aceitaPromo ? "Aceita promoções" : "Não aceita promoções"}</span>
        <AcaoForm acao={derrubarAcesso} ocultos={{ id }} confirmar="Encerrar o acesso deste cliente em todos os aparelhos?"><button className="btn btn-leve btn-p">Encerrar acessos ao site</button></AcaoForm>
      </div>
      {vs.map((v) => (
        <AcaoForm key={v.id} acao={salvarVeiculo} ocultos={{ id: v.id }} className="cartao flex flex-wrap items-end gap-3">
          <div className="pb-2"><Placa v={v.placa} /></div>
          <Campo rotulo="Modelo" className="flex-1"><input name="modelo" className="entrada" defaultValue={v.modelo} /></Campo>
          <Campo rotulo="Cor" className="w-32"><input name="cor" className="entrada" defaultValue={v.cor} /></Campo>
          <Campo rotulo="Porte"><select name="porte" className="entrada" defaultValue={v.porte}>{Object.entries(PORTES).map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></Campo>
          <button className="btn btn-leve">Salvar</button>
        </AcaoForm>
      ))}
      <section className="cartao overflow-x-auto">
        <h2>Histórico</h2>
        {!os.length ? <Vazio>Sem atendimentos.</Vazio> : (
          <table className="mt-2 w-full min-w-[36rem]">
            <thead><tr><th>OS</th><th>Data</th><th>Placa</th><th>Serviço</th><th className="num">Total</th><th>Situação</th></tr></thead>
            <tbody>{os.map(({ o, ...l }) => (
              <tr key={o.id}>
                <td><Link href={`/painel/os/${o.id}`} className="font-semibold text-vermelho underline">{o.id}</Link></td>
                <td>{dataHora(o.inicioPrevisto)}</td><td>{l.placa}</td><td>{l.itens}</td><td className="num">{reais(o.totalCents)}</td>
                <td><EtiquetaStatus s={o.status} />{o.status === "entregue" && l.pago < o.totalCents && <span className="block text-sm font-semibold text-perigo">Deve {reais(o.totalCents - l.pago)}</span>}</td>
              </tr>
            ))}</tbody>
          </table>
        )}
      </section>
    </div>
  );
}
