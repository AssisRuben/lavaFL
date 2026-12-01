import { randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { ErroNegocio } from "./util";

const pasta = () => path.resolve(/*turbopackIgnore: true*/ process.env.UPLOAD_DIR || "./uploads");

export async function salvarJpeg(buf: Buffer, prefixo: string) {
  if (buf.length > 5_000_000) throw new ErroNegocio("Foto muito grande.");
  if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8 || buf[2] !== 0xff) throw new ErroNegocio("Envie uma foto em JPEG.");
  await mkdir(pasta(), { recursive: true });
  const arquivo = `${prefixo}-${randomUUID()}.jpg`;
  await writeFile(path.join(pasta(), arquivo), buf);
  return arquivo;
}

export const lerArquivo = (nome: string) => readFile(path.join(pasta(), path.basename(nome))).catch(() => null);

export async function respostaImagem(nome: string | null | undefined) {
  const buf = nome ? await lerArquivo(nome) : null;
  if (!buf) return new Response("Não encontrada", { status: 404 });
  return new Response(new Uint8Array(buf), { headers: { "Content-Type": "image/jpeg", "Cache-Control": "private, max-age=86400" } });
}
