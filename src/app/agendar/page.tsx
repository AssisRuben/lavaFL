import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Topo } from "@/componentes/Marca";
import { visitante } from "@/lib/clienteAuth";
import { diasAbertos, servicosOpcoes } from "@/lib/consultas";
import { lerConfig } from "@/lib/ordens";
import { FormAgendar } from "./FormAgendar";

export const metadata: Metadata = { title: "Agendar lavagem" };

export default async function Agendar() {
  if ((await visitante())?.cliente) redirect("/minha/agendar");
  const [cfg, servicos, dias] = await Promise.all([lerConfig(), servicosOpcoes(true), diasAbertos()]);
  return (
    <>
      <Topo nome={cfg.nome} acao={<Link href="/acesso" className="flex-none font-semibold text-vermelho">Já sou cliente</Link>}>
      <h1 className="sm:text-3xl">Agende seu horário</h1>
      <p className="mt-2 text-white/85">
        Veja preços e horários{cfg.endereco && ` em ${cfg.endereco}`}. {cfg.formularioPublico ? "O pagamento é feito na loja." : "Você confirma pelo WhatsApp, sem senha."}
      </p>
      </Topo>
      <main className="mx-auto max-w-2xl px-4 pb-32">
      <FormAgendar servicos={servicos} dias={dias} formulario={cfg.formularioPublico} whatsapp={cfg.whatsappLoja} />
      </main>
    </>
  );
}
