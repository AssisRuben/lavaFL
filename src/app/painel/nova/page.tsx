import type { Metadata } from "next";
import { exigir } from "@/lib/auth";
import { ehData } from "@/lib/tempo";
import { diasAbertos, servicosOpcoes } from "@/lib/consultas";
import { FormNova } from "./FormNova";

export const metadata: Metadata = { title: "Novo carro" };

export default async function Nova({ searchParams }: PageProps<"/painel/nova">) {
  await exigir("dono", "caixa");
  const q = await searchParams;
  const [servicos, dias] = await Promise.all([servicosOpcoes(), diasAbertos(30)]);
  const hora = typeof q.hora === "string" && /^\d{2}:\d{2}$/.test(q.hora) ? q.hora : undefined;
  const inicial = ehData(q.data) && dias.some((d) => d.data === q.data) ? { data: q.data, hora } : undefined; // veio da agenda
  return (
    <div className="mx-auto max-w-2xl">
      <h1 className="mb-4">Novo carro</h1>
      <FormNova servicos={servicos} dias={dias} inicial={inicial} />
    </div>
  );
}
