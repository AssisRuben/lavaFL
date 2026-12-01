import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { count } from "drizzle-orm";
import { AcaoForm } from "@/componentes/AcaoForm";
import { Campo } from "@/componentes/basicos";
import { Portico } from "@/componentes/Marca";
import { db, usuarios } from "@/db";
import { usuarioAtual } from "@/lib/auth";
import { lerConfig } from "@/lib/ordens";
import { entrar } from "../acoes";

export const metadata: Metadata = { title: "Entrar" };

export default async function Entrar() {
  if (await usuarioAtual()) redirect("/painel");
  const [{ n }] = await db.select({ n: count() }).from(usuarios);
  if (!n) redirect("/primeiro-acesso");
  const cfg = await lerConfig();
  return (
    <Portico nome={cfg.nome}>
      <h1 className="mb-5">Entrar</h1>
      <AcaoForm acao={entrar} className="cartao grid grid-cols-1 gap-4">
        <Campo rotulo="Usuário"><input name="login" className="entrada" autoComplete="username" autoCapitalize="none" required /></Campo>
        <Campo rotulo="Senha"><input name="senha" type="password" className="entrada" autoComplete="current-password" required /></Campo>
        <button className="btn w-full">Entrar</button>
      </AcaoForm>
    </Portico>
  );
}
