import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";

const derivar = (senha: string, sal: Buffer) =>
  new Promise<Buffer>((ok, erro) => scrypt(senha, sal, 64, (e, k) => (e ? erro(e) : ok(k))));

export async function gerarHash(senha: string) {
  const sal = randomBytes(16);
  return `${sal.toString("hex")}:${(await derivar(senha, sal)).toString("hex")}`;
}

export async function conferirSenha(senha: string, hash: string) {
  const [sal, chave] = hash.split(":").map((x) => Buffer.from(x, "hex"));
  return timingSafeEqual(await derivar(senha, sal), chave);
}
