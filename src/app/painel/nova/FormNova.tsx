"use client";

import { useRef, useState } from "react";
import { novaOrdem } from "@/app/acoes";
import { AcaoForm } from "@/componentes/AcaoForm";
import { Campo } from "@/componentes/basicos";
import { EntradaMascara } from "@/componentes/EntradaMascara";
import { EscolhaHorario } from "@/componentes/EscolhaHorario";
import { disponiveis, EscolhaPorte, EscolhaServicos, total, type ServicoOpcao } from "@/componentes/Servicos";
import { Sugestoes, useSugestoes } from "@/componentes/Sugestoes";
import type { Sugestao } from "@/app/api/busca/route";
import type { Porte } from "@/db/schema";
import { duracao, erroCelular, erroPlaca, formataTelefone, mascaraCelular, mascaraPlaca, placaBR, reais } from "@/lib/util";

/** Segunda linha da sugestão: o que ajuda a reconhecer, sem repetir o que já está na primeira. */
function Detalhe({ s, sem }: { s: Sugestao; sem: "placa" | "nome" }) {
  const carro = s.placa ? [sem === "nome" && mascaraPlaca(s.placa), s.modelo, s.cor].filter(Boolean).join(" ") : "Sem carro cadastrado";
  const partes = sem === "placa" ? [carro, s.cliente?.nome] : [formataTelefone(s.cliente?.telefone ?? ""), carro];
  return <span className="text-sm text-suave">{partes.filter(Boolean).join(" · ")}</span>;
}

const primeiroNome = (n: string) => n.trim().split(/\s+/)[0].toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

const mesmos = (a: number[], b: number[]) => a.length === b.length && a.every((x) => b.includes(x));
const VAZIO = { nome: "", telefone: "", telefoneSalvo: "", modelo: "", cor: "", clienteId: "" };

/** `inicial`: dia e hora tocados na agenda; o formulário já abre em "Agendar". */
export function FormNova({ servicos, dias, inicial }: { servicos: ServicoOpcao[]; dias: { data: string; rotulo: string }[]; inicial?: { data: string; hora?: string } }) {
  const [placa, setPlaca] = useState("");
  const [d, setD] = useState(VAZIO);
  const [achado, setAchado] = useState("");
  const [porte, setPorte] = useState<Porte | "">("");
  const [ids, setIds] = useState<number[]>([]);
  const [quando, setQuando] = useState<"agora" | "agendado">(inicial ? "agendado" : "agora");
  const ultima = useRef("");
  const sugeridos = useRef<number[]>([]); // serviços que o sistema marcou pela última visita
  const clienteDaPlaca = useRef(false); // cliente veio da placa (trocar a placa o tira) ou foi escolhido pelo nome (fica)
  const nomeEscolhido = useRef("");
  const [foco, setFoco] = useState<"placa" | "nome" | null>(null);
  const t = total(servicos, porte, ids);
  const mudar = (k: keyof typeof VAZIO) => (e: React.ChangeEvent<HTMLInputElement>) => setD({ ...d, [k]: e.target.value });

  /**
   * Trocar o primeiro nome do cliente escolhido é outra pessoa: desfaz o vínculo e limpa o telefone,
   * senão a OS e os avisos iriam para quem foi escolhido antes. Corrigir o resto do nome mantém.
   */
  function mudarNome(e: React.ChangeEvent<HTMLInputElement>) {
    const nome = e.target.value;
    if (d.clienteId && primeiroNome(nome) !== primeiroNome(nomeEscolhido.current)) {
      clienteDaPlaca.current = false;
      nomeEscolhido.current = "";
      setD({ ...d, nome, clienteId: "", telefone: "", telefoneSalvo: "" });
    } else setD({ ...d, nome });
  }
  const escolherPorte = (p: Porte) => { setPorte(p); setIds((a) => disponiveis(servicos, p, a)); };

  // Sugestões: placa enquanto incompleta (completa, a busca exata já preenche); nome até escolher alguém.
  const placaParcial = placa.replace(/[^A-Z0-9]/g, "").length >= 2 && !placaBR(placa);
  const porPlaca = useSugestoes("placa", placa, foco === "placa" && placaParcial);
  const porNome = useSugestoes("nome", d.nome, foco === "nome" && d.nome.trim().length >= 2 && !(d.clienteId && d.nome === nomeEscolhido.current));

  /** Nome escolhido: sem placa digitada, vem o carro dele; com placa já digitada, é outro carro do mesmo cliente. */
  function escolherPeloNome(s: Sugestao) {
    if (s.placa && !placaBR(placa)) return void buscar(mascaraPlaca(s.placa));
    if (!s.cliente) return;
    const telefone = formataTelefone(s.cliente.telefone ?? "");
    nomeEscolhido.current = s.cliente.nome;
    clienteDaPlaca.current = false;
    setD((a) => ({ ...a, nome: s.cliente!.nome, telefone, telefoneSalvo: telefone, clienteId: String(s.cliente!.id) }));
    setFoco(null);
  }

  async function buscar(v: string) {
    setPlaca(v);
    const p = placaBR(v);
    if (!p) { setAchado(""); ultima.current = ""; return; } // ainda digitando: o resultado da placa anterior não vale
    if (p === ultima.current) return;
    ultima.current = p;
    const r = await fetch(`/api/placa/${p}`).catch(() => null);
    if (!r?.ok || ultima.current !== p) return;
    const j = await r.json();
    // Só troca os serviços se ninguém marcou nada à mão (vazio ou ainda o que o sistema sugeriu).
    const livre = !ids.length || mesmos(ids, sugeridos.current);
    if (j.veiculo) {
      const telefone = formataTelefone(j.cliente?.telefone ?? "");
      setD({ nome: j.cliente?.nome ?? "", telefone, telefoneSalvo: telefone, modelo: j.veiculo.modelo, cor: j.veiculo.cor, clienteId: String(j.cliente?.id ?? "") });
      clienteDaPlaca.current = true;
      nomeEscolhido.current = j.cliente?.nome ?? "";
      setPorte(j.veiculo.porte);
      const repetir = livre ? disponiveis(servicos, j.veiculo.porte, (j.ultimos as { id: number }[]).map((u) => u.id)) : [];
      sugeridos.current = repetir;
      setIds(livre ? repetir : disponiveis(servicos, j.veiculo.porte, ids));
      const nomes = servicos.filter((sv) => repetir.includes(sv.id)).map((sv) => sv.nome).join(" + ");
      setAchado([
        j.visitas ? `Cliente da casa, ${j.visitas} ${j.visitas === 1 ? "visita" : "visitas"}.` : "Veículo já cadastrado.",
        nomes && `Marcamos o da última vez: ${nomes}.`, j.cliente?.obs,
      ].filter(Boolean).join(" "));
    } else {
      // Trocou de placa: não fica com o dono da placa anterior. Cliente escolhido pelo nome fica (carro novo dele).
      if (clienteDaPlaca.current) { setD(VAZIO); clienteDaPlaca.current = false; }
      if (livre) setIds([]);
      sugeridos.current = [];
      setAchado("Primeira vez por aqui.");
    }
  }

  return (
    <AcaoForm acao={novaOrdem} className="grid grid-cols-1 gap-6">
      <section className="cartao space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <div onFocus={() => setFoco("placa")} onBlur={() => setFoco(null)}>
            <Sugestoes itens={porPlaca} aberta={foco === "placa" && placaParcial} escolher={(s) => s.placa && buscar(mascaraPlaca(s.placa))}
              linha={(s) => <><b className="tracking-wider">{mascaraPlaca(s.placa ?? "")}</b><Detalhe s={s} sem="placa" /></>}
              campo={(a) => (
                <Campo rotulo="Placa">
                  <EntradaMascara {...a} name="placa" value={placa} mascara={mascaraPlaca} mudar={buscar} validar={erroPlaca} completo={8} placeholder="ABC1D23 ou ABC-1234"
                    className="entrada text-xl font-bold tracking-wider placeholder:text-base placeholder:font-normal placeholder:tracking-normal" autoFocus autoComplete="off" autoCapitalize="characters" required />
                </Campo>
              )} />
          </div>
          <p className="self-end pb-3 text-sm font-medium text-vermelho" aria-live="polite">{achado}</p>
        </div>
        <EscolhaPorte porte={porte} mudar={escolherPorte} />
        <div className="grid gap-3 sm:grid-cols-2">
          <input type="hidden" name="clienteId" value={d.clienteId} />
          <div onFocus={() => setFoco("nome")} onBlur={() => setFoco(null)}>
            <Sugestoes itens={porNome} aberta={foco === "nome"} escolher={escolherPeloNome}
              linha={(s) => <><b>{s.cliente?.nome}</b><Detalhe s={s} sem="nome" /></>}
              campo={(a) => <Campo rotulo="Cliente"><input {...a} name="nome" value={d.nome} onChange={mudarNome} className="entrada" autoComplete="off" required /></Campo>} />
          </div>
          <Campo rotulo="WhatsApp (opcional)">
            {/* Número já cadastrado (pode ser fixo) passa como está; o padrão vale para o que for digitado. */}
            <EntradaMascara name="telefone" value={d.telefone} mascara={mascaraCelular} mudar={(telefone) => setD({ ...d, telefone })}
              validar={(v) => (v === d.telefoneSalvo ? "" : erroCelular(v))} completo={15} certo="Formato correto."
              className="entrada" inputMode="tel" autoComplete="off" placeholder="(85) 9XXXX-XXXX" />
          </Campo>
          <Campo rotulo="Modelo"><input name="modelo" value={d.modelo} onChange={mudar("modelo")} className="entrada" placeholder="Opcional" /></Campo>
          <Campo rotulo="Cor"><input name="cor" value={d.cor} onChange={mudar("cor")} className="entrada" placeholder="Opcional" /></Campo>
        </div>
      </section>
      <section className="space-y-3">
        <h2>Serviços</h2>
        <EscolhaServicos servicos={servicos} porte={porte} ids={ids} mudar={setIds} />
      </section>
      <section className="space-y-3">
        <h2>Quando</h2>
        <div className="grid grid-cols-2 gap-2">
          {(["agora", "agendado"] as const).map((q) => (
            <label key={q} className="opcao font-semibold">
              <input type="radio" name="quando" value={q} checked={quando === q} onChange={() => setQuando(q)} />{q === "agora" ? "Está aqui" : "Agendar"}
            </label>
          ))}
        </div>
        {quando === "agendado" && <EscolhaHorario dias={dias} porte={porte} ids={ids} inicial={inicial} />}
        <Campo rotulo="Observação"><textarea name="obs" className="entrada" rows={2} maxLength={500} placeholder="Opcional" /></Campo>
      </section>
      {/* Fica à vista enquanto a pessoa rola, logo acima da barra de baixo do celular. */}
      <div className="sticky bottom-[calc(4rem+env(safe-area-inset-bottom))] z-10 -mx-4 border-t border-linha bg-nevoa/95 px-4 py-3 md:bottom-0">
        <button className="btn btn-destaque w-full text-lg">
          {quando === "agora" ? "Dar entrada" : "Agendar"}{t.cents ? `: ${reais(t.cents)}, ${duracao(t.min)}` : ""}
        </button>
      </div>
    </AcaoForm>
  );
}
