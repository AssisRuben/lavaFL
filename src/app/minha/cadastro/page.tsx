import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AcaoForm } from "@/componentes/AcaoForm";
import { Campo } from "@/componentes/basicos";
import { Topo } from "@/componentes/Marca";
import { visitante } from "@/lib/clienteAuth";
import { lerConfig } from "@/lib/ordens";
import { formataTelefone, PORTES } from "@/lib/util";
import { cadastrar } from "../acoes";

export const metadata: Metadata = { title: "Seu cadastro" };

export default async function Cadastro() {
  const v = await visitante();
  if (!v) redirect("/acesso");
  if (v.cliente) redirect("/minha");
  const cfg = await lerConfig();
  return (
    <>
      <Topo nome={cfg.nome} largura="max-w-lg">
      <h1>Só falta isto</h1>
      <p className="mt-2 text-white/85">{v.telefone ? `Seu WhatsApp ${formataTelefone(v.telefone)} já está confirmado.` : "Confirme seu nome e conte qual é o seu veículo."}</p>
      </Topo>
      <main className="mx-auto max-w-lg space-y-4 px-4 pb-8">
      <AcaoForm acao={cadastrar} className="cartao grid grid-cols-1 gap-4">
        <Campo rotulo="Seu nome"><input name="nome" className="entrada" defaultValue={v.nomePerfil} autoComplete="name" required maxLength={80} /></Campo>
        {!v.telefone && <Campo rotulo="Telefone para contato (opcional)"><input name="telefone" className="entrada" inputMode="tel" autoComplete="tel-national" /></Campo>}
        <Campo rotulo="Placa"><input name="placa" className="entrada uppercase" autoCapitalize="characters" autoComplete="off" placeholder="ABC1D23" maxLength={8} required /></Campo>
        <fieldset>
          <legend className="mb-1 text-sm font-semibold">Porte</legend>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {Object.entries(PORTES).map(([k, n]) => <label key={k} className="opcao font-semibold"><input type="radio" name="porte" value={k} required />{n}</label>)}
          </div>
        </fieldset>
        <div className="grid grid-cols-2 gap-3">
          <Campo rotulo="Modelo (opcional)"><input name="modelo" className="entrada" placeholder="Onix" maxLength={60} /></Campo>
          <Campo rotulo="Cor (opcional)"><input name="cor" className="entrada" placeholder="Prata" maxLength={30} /></Campo>
        </div>
        <label className="opcao"><input type="checkbox" name="promo" />Quero receber promoções pelo WhatsApp</label>
        <p className="text-sm text-suave">Usamos seus dados para atender você e avisar sobre o seu veículo.</p>
        <button className="btn btn-destaque w-full">Concluir</button>
      </AcaoForm>
      </main>
    </>
  );
}
