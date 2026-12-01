import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Topo } from "@/componentes/Marca";
import { BotaoWhats } from "@/componentes/Whats";
import { visitante } from "@/lib/clienteAuth";
import { lerConfig } from "@/lib/ordens";

export const metadata: Metadata = { title: "Acesso" };

export default async function Acesso() {
  if (await visitante()) redirect("/minha");
  const cfg = await lerConfig();
  return (
    <>
      <Topo nome={cfg.nome} largura="max-w-md">
        <h1>Entre pelo WhatsApp</h1>
        <p className="mt-2 text-white/85">Mande uma mensagem e receba seu link de acesso na hora. Não precisa de senha.</p>
      </Topo>
      <main className="mx-auto max-w-md px-4 pb-8">
        <BotaoWhats numero={cfg.whatsappLoja} texto="Quero acessar" rotulo="Pedir meu link" />
      </main>
    </>
  );
}
