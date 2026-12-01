import type { Metadata } from "next";
import { exigir } from "@/lib/auth";
import { diasAbertos, servicosOpcoes } from "@/lib/consultas";
import { FormNova } from "./FormNova";

export const metadata: Metadata = { title: "Novo carro" };

export default async function Nova() {
  await exigir("dono", "caixa");
  const [servicos, dias] = await Promise.all([servicosOpcoes(), diasAbertos(30)]);
  return (
    <div className="mx-auto max-w-2xl">
      <h1 className="mb-4">Novo carro</h1>
      <FormNova servicos={servicos} dias={dias} />
    </div>
  );
}
