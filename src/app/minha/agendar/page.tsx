import type { Metadata } from "next";
import Link from "next/link";
import { Topo } from "@/componentes/Marca";
import { db } from "@/db";
import { ultimaLavagem, veiculosDo } from "@/lib/atendimentos";
import { exigirCliente } from "@/lib/clienteAuth";
import { diasAbertos, servicosOpcoes } from "@/lib/consultas";
import { lerConfig } from "@/lib/ordens";
import { FormMinha } from "./FormMinha";

export const metadata: Metadata = { title: "Agendar" };

export default async function AgendarMinha({ searchParams }: PageProps<"/minha/agendar">) {
  const { cliente } = await exigirCliente();
  const { repetir } = await searchParams;
  const [cfg, servicos, dias, carros, ultima] = await Promise.all([lerConfig(), servicosOpcoes(true), diasAbertos(), veiculosDo(db, cliente.id), ultimaLavagem(db, cliente.id)]);
  const copia = repetir && ultima && Number(repetir) === ultima.id ? { placa: ultima.placa, ids: ultima.servicoIds } : null;
  return (
    <>
      <Topo nome={cfg.nome} acao={<Link href="/minha" className="font-semibold text-vermelho">Voltar</Link>}><h1>Agendar lavagem</h1></Topo>
      <main className="mx-auto max-w-2xl px-4 pb-32">
      <FormMinha servicos={servicos} dias={dias} carros={carros} copia={copia} />
      </main>
    </>
  );
}
