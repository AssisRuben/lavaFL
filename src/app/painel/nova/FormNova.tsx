"use client";

import { useRef, useState } from "react";
import { novaOrdem } from "@/app/acoes";
import { AcaoForm } from "@/componentes/AcaoForm";
import { Campo } from "@/componentes/basicos";
import { EntradaMascara } from "@/componentes/EntradaMascara";
import { EscolhaHorario } from "@/componentes/EscolhaHorario";
import { disponiveis, EscolhaPorte, EscolhaServicos, total, type ServicoOpcao } from "@/componentes/Servicos";
import type { Porte } from "@/db/schema";
import { duracao, erroCelular, erroPlaca, formataTelefone, mascaraCelular, mascaraPlaca, placaBR, reais } from "@/lib/util";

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
  const t = total(servicos, porte, ids);
  const mudar = (k: keyof typeof VAZIO) => (e: React.ChangeEvent<HTMLInputElement>) => setD({ ...d, [k]: e.target.value });
  const escolherPorte = (p: Porte) => { setPorte(p); setIds((a) => disponiveis(servicos, p, a)); };

  async function buscar(v: string) {
    setPlaca(v);
    const p = placaBR(v);
    if (!p || p === ultima.current) return;
    ultima.current = p;
    const r = await fetch(`/api/placa/${p}`).catch(() => null);
    if (!r?.ok || ultima.current !== p) return;
    const j = await r.json();
    // Só troca os serviços se ninguém marcou nada à mão (vazio ou ainda o que o sistema sugeriu).
    const livre = !ids.length || mesmos(ids, sugeridos.current);
    if (j.veiculo) {
      const telefone = formataTelefone(j.cliente?.telefone ?? "");
      setD({ nome: j.cliente?.nome ?? "", telefone, telefoneSalvo: telefone, modelo: j.veiculo.modelo, cor: j.veiculo.cor, clienteId: String(j.cliente?.id ?? "") });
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
      setD((a) => (a.clienteId ? VAZIO : a)); // trocou de placa: não mantém o cliente anterior
      if (livre) setIds([]);
      sugeridos.current = [];
      setAchado("Primeira vez por aqui.");
    }
  }

  return (
    <AcaoForm acao={novaOrdem} className="grid grid-cols-1 gap-6">
      <section className="cartao space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <Campo rotulo="Placa">
            <EntradaMascara name="placa" value={placa} mascara={mascaraPlaca} mudar={buscar} validar={erroPlaca} completo={8} placeholder="ABC1D23 ou ABC-1234"
              className="entrada text-xl font-bold tracking-wider placeholder:text-base placeholder:font-normal placeholder:tracking-normal" autoFocus autoComplete="off" autoCapitalize="characters" required />
          </Campo>
          <p className="self-end pb-3 text-sm font-medium text-agua" aria-live="polite">{achado}</p>
        </div>
        <EscolhaPorte porte={porte} mudar={escolherPorte} />
        <div className="grid gap-3 sm:grid-cols-2">
          <input type="hidden" name="clienteId" value={d.clienteId} />
          <Campo rotulo="Cliente"><input name="nome" value={d.nome} onChange={mudar("nome")} className="entrada" required /></Campo>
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
