import type { Metadata } from "next";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { count } from "drizzle-orm";
import { AcaoForm } from "@/componentes/AcaoForm";
import { Campo } from "@/componentes/basicos";
import { Portico } from "@/componentes/Marca";
import { db, usuarios } from "@/db";
import { lerConfig } from "@/lib/ordens";
import { criarDono } from "../acoes";

export const metadata: Metadata = { title: "Primeiro acesso" };

export default async function PrimeiroAcesso() {
  await connection();
  const [{ n }] = await db.select({ n: count() }).from(usuarios);
  if (n) redirect("/entrar");
  const cfg = await lerConfig();
  return (
    <Portico nome={cfg.nome}>
      <h1 className="mb-2">Primeiro acesso</h1>
      <p className="mb-6 text-suave">Crie o usuário do dono. Os demais você cadastra depois, em Configurações.</p>
      <AcaoForm acao={criarDono} className="cartao grid grid-cols-1 gap-4">
        <Campo rotulo="Seu nome"><input name="nome" className="entrada" required /></Campo>
        <Campo rotulo="Usuário"><input name="login" className="entrada" autoCapitalize="none" autoComplete="username" required /></Campo>
        <Campo rotulo="Senha (mínimo 8 caracteres)"><input name="senha" type="password" minLength={8} className="entrada" autoComplete="new-password" required /></Campo>
        {process.env.SETUP_CODIGO && <Campo rotulo="Código de instalação"><input name="codigo" className="entrada" required /></Campo>}
        <button className="btn w-full">Criar e entrar</button>
      </AcaoForm>
    </Portico>
  );
}
