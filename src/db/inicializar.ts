import path from "node:path";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { config, db, servicoPrecos, servicos, type Porte } from ".";

const PADRAO = { abre: "08:00", fecha: "18:00" };

// Valores de exemplo: o dono ajusta em Configurações > Serviços.
// [preço em centavos, duração em minutos] por porte; ausência = não oferecido.
const EXEMPLOS: { nome: string; descricao: string; adicional?: boolean; p: Partial<Record<Porte, [number, number]>> }[] = [
  { nome: "Lavagem simples", descricao: "Externa, rodas e secagem", p: { moto: [2500, 30], hatch: [4000, 40], seda: [4500, 40], suv: [5500, 50], picape: [6500, 60] } },
  { nome: "Lavagem completa", descricao: "Externa, aspiração, painel e vidros", p: { hatch: [7000, 70], seda: [8000, 80], suv: [9500, 90], picape: [11000, 100] } },
  { nome: "Lavagem detalhada", descricao: "Completa com descontaminação e cera líquida", p: { moto: [6000, 60], hatch: [13000, 120], seda: [14500, 130], suv: [17000, 150], picape: [19000, 160] } },
  { nome: "Cera", descricao: "Proteção e brilho", adicional: true, p: { moto: [1500, 15], hatch: [3000, 20], seda: [3000, 20], suv: [4000, 25], picape: [4500, 30] } },
  { nome: "Lavagem de motor", descricao: "", adicional: true, p: { hatch: [5000, 30], seda: [5000, 30], suv: [6000, 30], picape: [6000, 30] } },
  { nome: "Hidratação de couro", descricao: "", adicional: true, p: { hatch: [8000, 40], seda: [8000, 40], suv: [10000, 50], picape: [9000, 45] } },
];

export async function inicializarBanco() {
  await migrate(db, { migrationsFolder: path.join(process.cwd(), "drizzle") });
  const criada = await db.insert(config)
    .values({ id: 1, horarios: [null, PADRAO, PADRAO, PADRAO, PADRAO, PADRAO, { abre: "08:00", fecha: "16:00" }] })
    .onConflictDoNothing().returning();
  if (!criada.length) return;
  for (const [i, s] of EXEMPLOS.entries()) {
    const [novo] = await db.insert(servicos)
      .values({ nome: s.nome, descricao: s.descricao, adicional: s.adicional ?? false, ordem: i }).returning();
    await db.insert(servicoPrecos).values(
      Object.entries(s.p).map(([porte, [precoCents, duracaoMin]]) => ({ servicoId: novo.id, porte: porte as Porte, precoCents, duracaoMin })),
    );
  }
}
