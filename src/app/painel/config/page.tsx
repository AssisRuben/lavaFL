import type { Metadata } from "next";
import Link from "next/link";
import { asc, desc, eq } from "drizzle-orm";
import { criarUsuario, salvarLoja, salvarServico, salvarUsuario } from "@/app/acoes";
import { AcaoForm } from "@/componentes/AcaoForm";
import { Campo } from "@/componentes/basicos";
import { AVISOS, avisoLigado, type TipoAviso } from "@/lib/avisos";
import { auditoria, db, servicoPrecos, servicos, usuarios } from "@/db";
import { exigir } from "@/lib/auth";
import { mpConfigurado } from "@/lib/mercadopago";
import { lerConfig } from "@/lib/ordens";
import { dataHora } from "@/lib/tempo";
import { DIAS, formataTelefone, PAPEIS, PORTES } from "@/lib/util";

export const metadata: Metadata = { title: "Configurações" };

const ABAS = { servicos: "Serviços e preços", loja: "Loja", equipe: "Equipe", registro: "Registro de ações" };

export default async function Config({ searchParams }: PageProps<"/painel/config">) {
  const u = await exigir("dono");
  const q = (await searchParams).aba;
  const aba = typeof q === "string" && q in ABAS ? (q as keyof typeof ABAS) : "servicos";
  return (
    <div className="space-y-4">
      <h1>Configurações</h1>
      <nav className="flex gap-2 overflow-x-auto p-1" aria-label="Seções">
        {Object.entries(ABAS).map(([k, n]) => <Link key={k} href={`?aba=${k}`} aria-current={k === aba ? "page" : undefined} className={`btn btn-p flex-none ${k === aba ? "" : "btn-leve"}`}>{n}</Link>)}
      </nav>
      {aba === "servicos" && <Servicos />}
      {aba === "loja" && <Loja />}
      {aba === "equipe" && <Equipe eu={u.id} />}
      {aba === "registro" && <Registro />}
    </div>
  );
}

async function Servicos() {
  const [ss, ps] = await Promise.all([db.select().from(servicos).orderBy(asc(servicos.adicional), asc(servicos.ordem), asc(servicos.id)), db.select().from(servicoPrecos)]);
  const novo = { id: 0, nome: "", descricao: "", adicional: false, online: true, ativo: true, ordem: ss.length };
  return (
    <div className="space-y-3">
      <p className="text-suave">Deixe o preço vazio nos portes em que o serviço não é oferecido. Ordens já abertas mantêm o preço combinado.</p>
      {[...ss, novo].map((s) => (
        <details key={s.id || `novo-${ss.length}`} className="cartao">
          <summary className="font-bold">
            {s.nome || "Novo serviço"} {s.adicional && <span className="etiqueta">Adicional</span>} {!s.ativo && <span className="etiqueta bg-perigo-clara text-perigo">Desativado</span>}
          </summary>
          <AcaoForm acao={salvarServico} ocultos={s.id ? { id: s.id } : {}} limpar={!s.id} className="grid grid-cols-1 gap-3 pt-3">
            <div className="grid gap-3 sm:grid-cols-[1fr_2fr_6rem]">
              <Campo rotulo="Nome"><input name="nome" className="entrada" defaultValue={s.nome} required /></Campo>
              <Campo rotulo="Descrição"><input name="descricao" className="entrada" defaultValue={s.descricao} /></Campo>
              <Campo rotulo="Posição"><input name="ordem" type="number" min={0} className="entrada" defaultValue={s.ordem} /></Campo>
            </div>
            <table className="w-full max-w-md">
              <thead><tr><th>Porte</th><th>Preço (R$)</th><th>Minutos</th></tr></thead>
              <tbody>{Object.entries(PORTES).map(([k, n]) => {
                const p = ps.find((x) => x.servicoId === s.id && x.porte === k);
                return (
                  <tr key={k}>
                    <td className="align-middle">{n}</td>
                    <td><input name={`preco_${k}`} inputMode="decimal" className="entrada" defaultValue={p ? (p.precoCents / 100).toFixed(2).replace(".", ",") : ""} aria-label={`Preço ${n}`} /></td>
                    <td><input name={`dur_${k}`} type="number" min={5} className="entrada" defaultValue={p?.duracaoMin ?? 30} aria-label={`Minutos ${n}`} /></td>
                  </tr>
                );
              })}</tbody>
            </table>
            <div className="flex flex-wrap gap-2">
              <label className="opcao"><input type="checkbox" name="adicional" defaultChecked={s.adicional} />É adicional</label>
              <label className="opcao"><input type="checkbox" name="online" defaultChecked={s.online} />Aparece no site</label>
              <label className="opcao"><input type="checkbox" name="ativo" defaultChecked={s.ativo} />Ativo</label>
            </div>
            <button className="btn">Salvar serviço</button>
          </AcaoForm>
        </details>
      ))}
    </div>
  );
}

async function Loja() {
  const c = await lerConfig();
  const pct = (v: number) => (v / 100).toFixed(2).replace(".", ",");
  return (
    <AcaoForm acao={salvarLoja} className="grid grid-cols-1 gap-4">
      <section className="cartao grid gap-3 sm:grid-cols-2">
        <h2 className="sm:col-span-2">Identificação</h2>
        <Campo rotulo="Nome da loja"><input name="nome" className="entrada" defaultValue={c.nome} required /></Campo>
        <Campo rotulo="Telefone exibido ao cliente"><input name="telefone" className="entrada" defaultValue={c.telefone} /></Campo>
        <Campo rotulo="Endereço" className="sm:col-span-2"><input name="endereco" className="entrada" defaultValue={c.endereco} /></Campo>
        <Campo rotulo="WhatsApp do dono (recebe o resumo do dia)"><input name="telefoneDono" className="entrada" defaultValue={formataTelefone(c.telefoneDono)} /></Campo>
      </section>
      <section className="cartao space-y-3">
        <h2>Agenda</h2>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
          <Campo rotulo="Carros ao mesmo tempo (boxes)"><input name="boxes" type="number" className="entrada" defaultValue={c.boxes} /></Campo>
          <Campo rotulo="Intervalo entre horários (min)"><input name="intervaloMin" type="number" className="entrada" defaultValue={c.intervaloMin} /></Campo>
          <Campo rotulo="Antecedência mínima no site (min)"><input name="antecedenciaMin" type="number" className="entrada" defaultValue={c.antecedenciaMin} /></Campo>
          <Campo rotulo="Dias abertos no site"><input name="diasAgenda" type="number" className="entrada" defaultValue={c.diasAgenda} /></Campo>
          <Campo rotulo="Lembrete (horas antes, 0 = não)"><input name="lembreteHoras" type="number" className="entrada" defaultValue={c.lembreteHoras} /></Campo>
        </div>
        <table><thead><tr><th>Dia</th><th>Abre</th><th>Fecha</th></tr></thead><tbody>
          {DIAS.map((n, i) => (
            <tr key={n}>
              <td className="align-middle"><label className="flex items-center gap-2"><input type="checkbox" name={`dia${i}`} defaultChecked={!!c.horarios[i]} className="size-5 accent-vermelho" />{n}</label></td>
              <td><input type="time" name={`abre${i}`} className="entrada" defaultValue={c.horarios[i]?.abre ?? "08:00"} aria-label={`${n} abre`} /></td>
              <td><input type="time" name={`fecha${i}`} className="entrada" defaultValue={c.horarios[i]?.fecha ?? "18:00"} aria-label={`${n} fecha`} /></td>
            </tr>
          ))}
        </tbody></table>
      </section>
      <section className="cartao grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <h2 className="sm:col-span-2 lg:col-span-3">Pagamento</h2>
        <p className="text-sm text-suave sm:col-span-2 lg:col-span-3">{mpConfigurado() ? "Mercado Pago ligado: o Pix é gerado com o valor e a baixa é automática. Se ele falhar, o sistema usa a chave abaixo e a baixa volta a ser manual." : "Mercado Pago desligado (MP_ACCESS_TOKEN no servidor). Enquanto isso, o Pix usa a chave abaixo e a baixa é manual."}</p>
        <Campo rotulo="Chave Pix"><input name="pixChave" className="entrada" defaultValue={c.pixChave} placeholder="Celular: +5511…" /></Campo>
        <Campo rotulo="Cidade (Pix)"><input name="pixCidade" className="entrada" defaultValue={c.pixCidade} /></Campo>
        <Campo rotulo="Taxa do Pix no Mercado Pago (%)"><input name="taxaPix" inputMode="decimal" className="entrada" defaultValue={pct(c.taxaPix)} /></Campo>
        <Campo rotulo="Taxa débito (%)"><input name="taxaDebito" inputMode="decimal" className="entrada" defaultValue={pct(c.taxaDebito)} /></Campo>
        <Campo rotulo="Taxa crédito (%)"><input name="taxaCredito" inputMode="decimal" className="entrada" defaultValue={pct(c.taxaCredito)} /></Campo>
        <Campo rotulo="Desconto máx. da recepção (%)"><input name="descontoMaxPct" type="number" className="entrada" defaultValue={c.descontoMaxPct} /></Campo>
      </section>
      <section className="cartao space-y-3">
        <h2>WhatsApp</h2>
        <div className="grid gap-3 sm:grid-cols-2">
          <Campo rotulo="WhatsApp da loja (usado nos botões do site)"><input name="whatsappLoja" className="entrada" inputMode="tel" defaultValue={c.whatsappLoja} /></Campo>
          <Campo rotulo="Nome do agente"><input name="agenteNome" className="entrada" defaultValue={c.agenteNome} required /></Campo>
          <Campo rotulo="Orientações para o agente" className="sm:col-span-2"><textarea name="agenteInstrucoes" className="entrada" rows={4} maxLength={2000} defaultValue={c.agenteInstrucoes} placeholder="Ex.: fale sempre de você para o cliente. Nunca prometa horário de entrega exato." /></Campo>
          <p className="text-sm text-suave sm:col-span-2">Perguntas e respostas dos clientes (o que a loja faz, comodidades, regras) ficam na <Link href="/painel/conhecimento" className="font-semibold underline">base de conhecimento</Link>.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <label className="opcao"><input type="checkbox" name="botAtivo" defaultChecked={c.botAtivo} />Agente responde as mensagens</label>
          <label className="opcao"><input type="checkbox" name="formularioPublico" defaultChecked={c.formularioPublico} />Agendar no site sem WhatsApp (reserva, se o WhatsApp cair)</label>
        </div>
        <h2>Avisos automáticos ao cliente</h2>
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {Object.entries(AVISOS).map(([k, a]) => <label key={k} className="opcao py-2"><input type="checkbox" name={`aviso_${k}`} defaultChecked={avisoLigado(c, k as TipoAviso)} />{a.nome}</label>)}
        </div>
      </section>
      <button className="btn">Salvar configurações</button>
    </AcaoForm>
  );
}

async function Equipe({ eu }: { eu: number }) {
  const us = await db.select().from(usuarios).orderBy(desc(usuarios.ativo), asc(usuarios.nome));
  const papeis = Object.entries(PAPEIS).map(([k, n]) => <option key={k} value={k}>{n}</option>);
  return (
    <div className="space-y-3">
      <p className="text-suave">Lavador vê o pátio e a vistoria, sem valores. Recepção usa agenda, clientes e caixa. Dono vê tudo.</p>
      {us.map((x) => (
        <AcaoForm key={x.id} acao={salvarUsuario} ocultos={{ id: x.id }} className="cartao flex flex-wrap items-end gap-3">
          <p className="min-w-40 flex-1 pb-2"><b>{x.nome}</b><span className="block text-sm text-suave">{x.login}{x.id === eu && " (você)"}</span></p>
          <Campo rotulo="Papel"><select name="papel" className="entrada" defaultValue={x.papel}>{papeis}</select></Campo>
          <Campo rotulo="Nova senha"><input name="novaSenha" type="password" autoComplete="new-password" className="entrada" placeholder="Manter" /></Campo>
          <label className="opcao"><input type="checkbox" name="ativo" defaultChecked={x.ativo} />Ativo</label>
          <button className="btn btn-leve">Salvar</button>
        </AcaoForm>
      ))}
      <AcaoForm acao={criarUsuario} limpar className="cartao grid items-end gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <h2 className="sm:col-span-2 lg:col-span-5">Nova pessoa</h2>
        <Campo rotulo="Nome"><input name="nome" className="entrada" required /></Campo>
        <Campo rotulo="Usuário"><input name="login" className="entrada" autoCapitalize="none" autoComplete="off" required /></Campo>
        <Campo rotulo="Senha"><input name="senha" type="password" minLength={8} autoComplete="new-password" className="entrada" required /></Campo>
        <Campo rotulo="Papel"><select name="papel" className="entrada" defaultValue="lavador">{papeis}</select></Campo>
        <button className="btn">Cadastrar</button>
      </AcaoForm>
    </div>
  );
}

async function Registro() {
  const linhas = await db.select({ a: auditoria, quem: usuarios.nome }).from(auditoria).leftJoin(usuarios, eq(usuarios.id, auditoria.usuarioId)).orderBy(desc(auditoria.id)).limit(200);
  return (
    <div className="cartao overflow-x-auto">
      <table className="w-full min-w-[40rem]">
        <thead><tr><th>Quando</th><th>Quem</th><th>Ação</th><th>Onde</th><th>Detalhes (valores em centavos)</th></tr></thead>
        <tbody>{linhas.map(({ a, quem }) => (
          <tr key={a.id}><td className="whitespace-nowrap">{dataHora(a.criadoEm)}</td><td>{quem ?? "Cliente (site)"}</td><td>{a.acao.replaceAll("_", " ")}</td><td>{a.alvo}</td><td className="break-all text-sm text-suave">{Object.keys(a.detalhes).length > 0 && JSON.stringify(a.detalhes)}</td></tr>
        ))}</tbody>
      </table>
    </div>
  );
}
