import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";

export type Banco = PostgresJsDatabase<typeof schema>;
/** Conexão ou transação: as regras de negócio aceitam as duas. */
export type Tx = Banco | Parameters<Parameters<Banco["transaction"]>[0]>[0];

// Só a conexão sobrevive à recarga do next dev. O Drizzle fica no módulo: ele guarda os nomes das colunas na memória
// e, se sobrevivesse, não veria coluna nova até reiniciar o servidor.
const g = globalThis as unknown as { __sql?: ReturnType<typeof postgres> };
let banco: Banco | undefined;

function conectar(): Banco {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL não definida (veja .env.example)");
  g.__sql ??= postgres(url, { max: 10, onnotice: () => {} });
  return drizzle(g.__sql, { schema, casing: "snake_case" });
}

// Conecta só no primeiro uso, para o build não precisar de banco.
export const db: Banco = new Proxy({} as Banco, {
  get(_t, p) {
    banco ??= conectar();
    const v = Reflect.get(banco, p);
    return typeof v === "function" ? v.bind(banco) : v;
  },
});

export async function fecharBanco() {
  await g.__sql?.end();
  g.__sql = undefined;
  banco = undefined;
}

export * from "./schema";
