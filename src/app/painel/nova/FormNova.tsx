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

const VAZIO = { nome: "", telefone: "", telefoneSalvo: "", modelo: "", cor: "", clienteId: "" };

export function FormNova({ servicos, dias }: { servicos: ServicoOpcao[]; dias: { data: string; rotulo: string }[] }) {
  const [placa, setPlaca] = useState("");
  const [d, setD] = useState(VAZIO);
  const [achado, setAchado] = useState("");
  const [porte, setPorte] = useState<Porte | "">("");
  const [ids, setIds] = useState<number[]>([]);
  const [quando, setQuando] = useState<"agora" | "agendado">("agora");
  const ultima = useRef("");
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
    if (j.veiculo) {
      const telefone = formataTelefone(j.cliente?.telefone ?? "");
      setD({ nome: j.cliente?.nome ?? "", telefone, telefoneSalvo: telefone, modelo: j.veiculo.modelo, cor: j.veiculo.cor, clienteId: String(j.cliente?.id ?? "") });
      escolherPorte(j.veiculo.porte);
      setAchado(j.visitas ? `Cliente da casa, ${j.visitas} ${j.visitas === 1 ? "visita" : "visitas"}.${j.cliente?.obs ? ` ${j.cliente.obs}` : ""}` : "Veículo já cadastrado.");
    } else {
      setD((a) => (a.clienteId ? VAZIO : a)); // trocou de placa: não mantém o cliente anterior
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
        {quando === "agendado" && <EscolhaHorario dias={dias} porte={porte} ids={ids} />}
        <Campo rotulo="Observação"><textarea name="obs" className="entrada" rows={2} maxLength={500} placeholder="Opcional" /></Campo>
      </section>
      <button className="btn btn-destaque w-full text-lg">
        {quando === "agora" ? "Dar entrada" : "Agendar"}{t.cents ? `: ${reais(t.cents)}, ${duracao(t.min)}` : ""}
      </button>
    </AcaoForm>
  );
}
