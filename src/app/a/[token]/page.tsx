import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AcaoForm } from "@/componentes/AcaoForm";
import { Topo } from "@/componentes/Marca";
import { BotaoWhats } from "@/componentes/Whats";
import { db } from "@/db";
import { visitante } from "@/lib/clienteAuth";
import { clienteDoContato, ehTelefone, lerAcesso } from "@/lib/contatos";
import { lerConfig } from "@/lib/ordens";
import { continuar } from "../../minha/acoes";

export const metadata: Metadata = { title: "Seu acesso", referrer: "no-referrer" };

export default async function Entrada({ params }: PageProps<"/a/[token]">) {
  const { token } = await params;
  const [a, v, cfg] = await Promise.all([/^[\w-]{20,80}$/.test(token) ? lerAcesso(token) : null, visitante(), lerConfig()]);
  if (!a && v) redirect("/minha"); // reabriu o link já usado neste aparelho
  const nome = a && ((await clienteDoContato(db, a.contato))?.nome ?? a.nome).split(" ")[0];
  return (
    <>
      <Topo nome={cfg.nome} largura="max-w-md">
        <h1>{a ? <>Oi{nome && `, ${nome}`}!</> : "Este link já foi usado ou venceu"}</h1>
        <p className="mt-2 text-white/85">
          {!a ? "Por segurança, cada link vale por pouco tempo e só uma vez."
            : ehTelefone(a.contato) ? `Entrar com o WhatsApp de final ${a.contato.slice(-4)}.` : "Entrar com o seu WhatsApp."}
        </p>
      </Topo>
      <main className="mx-auto max-w-md space-y-4 px-4 pb-8">
      {a ? (
        <>
          <AcaoForm acao={continuar} ocultos={{ token }}><button className="btn btn-destaque w-full">Continuar{nome && ` como ${nome}`}</button></AcaoForm>
          <p className="text-sm text-suave">Este aparelho fica conectado por 90 dias. Não é você? Feche esta página.</p>
        </>
      ) : (
        <BotaoWhats numero={cfg.whatsappLoja} texto="Quero acessar" rotulo="Pedir um novo link" />
      )}
      </main>
    </>
  );
}
