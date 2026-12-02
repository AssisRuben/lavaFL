import { count, eq } from "drizzle-orm";
import { conversas, db } from "@/db";
import { exigir } from "@/lib/auth";
import { lerConfig } from "@/lib/ordens";
import { Chamados } from "@/componentes/Chamados";
import { Recados } from "@/componentes/Recado";
import { Menu, type ItemMenu } from "./Menu";

export default async function PainelLayout({ children }: LayoutProps<"/painel">) {
  const u = await exigir();
  const [cfg, [{ n }]] = await Promise.all([
    lerConfig(), db.select({ n: count() }).from(conversas).where(eq(conversas.aguardandoHumano, true)),
  ]);
  const links: ItemMenu[] = [
    { href: "/painel", nome: "Pátio", icone: "patio", barra: true },
    ...(u.papel !== "lavador" ? [
      { href: "/painel/agenda", nome: "Agenda", icone: "agenda", barra: true },
      { href: "/painel/caixa", nome: "Caixa", icone: "caixa", barra: true },
      { href: "/painel/clientes", nome: "Clientes", icone: "clientes" },
      { href: "/painel/whatsapp", nome: "WhatsApp", icone: "whatsapp", aviso: n },
    ] satisfies ItemMenu[] : []),
    ...(u.papel === "dono" ? [{ href: "/painel/financeiro", nome: "Financeiro", icone: "financeiro" }, { href: "/painel/config", nome: "Configurações", icone: "config" }] satisfies ItemMenu[] : []),
    { href: "/painel/conta", nome: "Minha conta", icone: "conta" },
  ];
  return (
    <div className="min-h-dvh">
      <Menu loja={cfg.nome} links={links} podeCriar={u.papel !== "lavador"} />
      <main className="mx-auto max-w-7xl px-4 pb-[calc(6rem+env(safe-area-inset-bottom))] pt-6 md:pb-6">{children}</main>
      <Recados />
      {u.papel !== "lavador" && <Chamados />}
    </div>
  );
}
