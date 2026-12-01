import { expect, test } from "vitest";
import { crc16, pixCopiaECola } from "@/lib/pix";
import { conferirSenha, gerarHash } from "@/lib/senha";
import { dataHora, dataLocal, diaSemana, ehData, horaLocal, instante, limitesMes, somaDias } from "@/lib/tempo";
import { centavos, erroCelular, erroPlaca, mascaraCelular, mascaraPlaca, placaBR, reais, telefoneBR } from "@/lib/util";
import { cabe, horariosLivres, ocupacaoDe, proximaVaga } from "@/lib/vagas";

const M = 60_000;

test("dinheiro", () => {
  expect(centavos("1.234,56")).toBe(123456);
  expect(centavos("R$ 45")).toBe(4500);
  expect(centavos("45,5")).toBe(4550);
  expect(centavos("45.50")).toBe(4550);
  expect(centavos("1.000")).toBe(100000);
  for (const ruim of ["", "abc", "-5", "1,234,5"]) expect(centavos(ruim)).toBeNull();
  expect(reais(123456)).toBe("R$ 1.234,56");
});

test("telefone e placa", () => {
  expect(telefoneBR("(11) 98765-4321")).toBe("5511987654321");
  expect(telefoneBR("551187654321")).toBe("5511987654321"); // JID sem o 9º dígito
  expect(telefoneBR("55987654321")).toBe("5555987654321"); // DDD 55
  expect(telefoneBR("1133334444")).toBe("551133334444");
  expect(telefoneBR("123")).toBeNull();
  expect(placaBR("abc-1d23")).toBe("ABC1D23");
  expect(placaBR("ABC1234")).toBe("ABC1234");
  expect(placaBR("AB12345")).toBeNull();
});

test("máscaras de placa e celular", () => {
  const digitar = (m: (v: string) => string, v: string) => [...v].reduce((a, ch) => m(a + ch), "");
  expect(digitar(mascaraPlaca, "abc1d23")).toBe("ABC1D23");
  expect(digitar(mascaraPlaca, "abc-1234")).toBe("ABC-1234");
  expect(digitar(mascaraPlaca, "abc1234")).toBe("ABC-1234");
  expect(mascaraPlaca("ABC 1D23 9")).toBe("ABC1D23");
  expect(digitar(mascaraPlaca, "1ab2c")).toBe("ABC");
  expect(mascaraPlaca("ABC-1")).toBe("ABC1"); // apagando, o hífen sai sozinho
  expect(["", "ABC1D23", "ABC-1234", "ABC1"].map((v) => !erroPlaca(v))).toEqual([true, true, true, false]);

  expect(digitar(mascaraCelular, "85988887777")).toBe("(85) 98888-7777");
  expect(digitar(mascaraCelular, "5585988887777")).toBe("(85) 98888-7777");
  expect(mascaraCelular("+55 91 98888-7777")).toBe("(91) 98888-7777");
  expect(digitar(mascaraCelular, "559888877771")).toBe("(55) 98888-7777"); // DDD 55
  expect(["", "8", "85", "859", "8598888", "85988887"].map(mascaraCelular)).toEqual(["", "(8", "(85", "(85) 9", "(85) 98888", "(85) 98888-7"]);
  expect(erroCelular("")).toBe("");
  expect(erroCelular("(85) 98888-7777")).toBe("");
  expect(erroCelular("(20) 98888-7777")).toContain("DDD 20");
  expect(erroCelular("(85) 32221-111")).toContain("começa com 9");
  expect(erroCelular("(85) 98888-777")).toContain("incompleto");
});

test("fuso da loja", () => {
  const d = instante("2026-12-01", "08:00");
  expect(d.toISOString()).toBe("2026-12-01T11:00:00.000Z");
  expect(horaLocal(d)).toBe("08:00");
  expect(dataLocal(new Date("2026-12-02T02:30:00Z"))).toBe("2026-12-01");
  expect(diaSemana("2026-12-01")).toBe(2);
  expect(somaDias("2026-12-31", 1)).toBe("2027-01-01");
  expect(limitesMes("2026-12")).toEqual(["2026-12-01", "2027-01-01"]);
  expect(dataHora(d)).toBe("ter 01/12 às 08:00");
  expect(ehData("2026-02-30")).toBe(false);
});

test("agenda respeita boxes, duração e fechamento", () => {
  const base = { abre: 0, fecha: 120 * M, passoMin: 30, boxes: 2, aPartirDe: 0 };
  const ocup = [{ ini: 0, fim: 60 * M }, { ini: 30 * M, fim: 90 * M }];
  // 30-60 está com os dois boxes cheios
  expect(horariosLivres({ ...base, duracaoMin: 30, ocup }).map((t) => t / M)).toEqual([0, 60, 90]);
  expect(horariosLivres({ ...base, duracaoMin: 60, ocup }).map((t) => t / M)).toEqual([60]);
  expect(horariosLivres({ ...base, duracaoMin: 121, ocup: [] })).toEqual([]);
  expect(horariosLivres({ ...base, passoMin: 0, duracaoMin: 30, ocup: [] })).toEqual([]);
  expect(cabe([{ ini: 0, fim: 10 }, { ini: 10, fim: 20 }], 0, 20, 2)).toBe(true);
  expect(proximaVaga(ocup, 30 * M, 30, 2)).toBe(60 * M);
  expect(proximaVaga([], 5, 30, 1)).toBe(5);
});

test("ocupação conforme o andamento", () => {
  const o = { inicioPrevisto: new Date(0), inicioEm: null, duracaoMin: 30 };
  expect(ocupacaoDe({ ...o, status: "aguardando" }, 20 * M)).toEqual({ ini: 20 * M, fim: 50 * M });
  expect(ocupacaoDe({ ...o, status: "lavando", inicioEm: new Date(0) }, 60 * M)).toEqual({ ini: 0, fim: 65 * M });
  expect(ocupacaoDe({ ...o, status: "pronto" }, 0)).toBeNull();
});

test("Pix copia e cola", () => {
  expect(crc16("123456789")).toBe("29B1"); // vetor oficial do CRC-16/CCITT-FALSE
  const p = pixCopiaECola({ chave: "a@b.com", nome: "Lava João", cidade: "São Paulo", cents: 4500, txid: "OS12" });
  expect(p).toContain("br.gov.bcb.pix0107a@b.com");
  expect(p).toContain("540545.00");
  expect(p).toContain("5909Lava Joao6009Sao Paulo");
  expect(crc16(p.slice(0, -4))).toBe(p.slice(-4));
});

test("senha", async () => {
  const h = await gerarHash("segredo123");
  expect(await conferirSenha("segredo123", h)).toBe(true);
  expect(await conferirSenha("errada", h)).toBe(false);
});
