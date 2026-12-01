import type { Metadata } from "next";
import { sair, trocarSenha } from "@/app/acoes";
import { AcaoForm } from "@/componentes/AcaoForm";
import { Campo } from "@/componentes/basicos";
import { exigir } from "@/lib/auth";
import { PAPEIS } from "@/lib/util";

export const metadata: Metadata = { title: "Minha conta" };

export default async function Conta() {
  const u = await exigir();
  return (
    <div className="mx-auto max-w-sm space-y-4">
      <h1>{u.nome}</h1>
      <p className="text-suave">{PAPEIS[u.papel]}</p>
      <AcaoForm acao={trocarSenha} limpar className="cartao grid grid-cols-1 gap-3">
        <h2>Trocar senha</h2>
        <Campo rotulo="Senha atual"><input name="atual" type="password" autoComplete="current-password" className="entrada" required /></Campo>
        <Campo rotulo="Nova senha"><input name="nova" type="password" minLength={8} autoComplete="new-password" className="entrada" required /></Campo>
        <button className="btn btn-leve">Trocar senha</button>
      </AcaoForm>
      <form action={sair}><button className="btn btn-perigo w-full">Sair</button></form>
    </div>
  );
}
