// Pix "copia e cola" estático (padrão BR Code do Banco Central), sem depender de intermediador.
const campo = (id: string, v: string) => id + String(v.length).padStart(2, "0") + v;

const limpa = (s: string, max: number) =>
  s.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^A-Za-z0-9 ]/g, "").trim().slice(0, max);

export function crc16(s: string) {
  let crc = 0xffff;
  for (let i = 0; i < s.length; i++) {
    crc ^= s.charCodeAt(i) << 8;
    for (let j = 0; j < 8; j++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return crc.toString(16).toUpperCase().padStart(4, "0");
}

export function pixCopiaECola(p: { chave: string; nome: string; cidade: string; cents: number; txid: string }) {
  const base =
    campo("00", "01") +
    campo("26", campo("00", "br.gov.bcb.pix") + campo("01", p.chave.trim())) +
    campo("52", "0000") + campo("53", "986") + campo("54", (p.cents / 100).toFixed(2)) + campo("58", "BR") +
    campo("59", limpa(p.nome, 25) || "LAVA JATO") + campo("60", limpa(p.cidade, 15) || "BRASIL") +
    campo("62", campo("05", p.txid.replace(/[^A-Za-z0-9]/g, "").slice(0, 25) || "***")) + "6304";
  return base + crc16(base);
}
