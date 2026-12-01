import type { AvisosConfig } from "@/db/schema";

// Avisos automáticos que o cliente recebe conforme a equipe trabalha. O dono liga e desliga em Configurações.
export const AVISOS = {
  confirmado: { nome: "Horário marcado ou remarcado", padrao: true },
  lembrete: { nome: "Lembrete antes do horário", padrao: true },
  chegada: { nome: "Veículo recebido, com previsão", padrao: true },
  vistoria: { nome: "Vistoria registrada", padrao: true },
  lavando: { nome: "Lavagem iniciada", padrao: true },
  acabamento: { nome: "Entrou no acabamento", padrao: false },
  pronto: { nome: "Finalizado, pode buscar", padrao: true },
  fotos: { nome: "Fotos da entrada e da saída", padrao: true },
  alterado: { nome: "Serviços ou valor alterados", padrao: true },
  pagamento: { nome: "Pagamento recebido", padrao: true },
  entregue: { nome: "Agradecimento e avaliação", padrao: true },
  faltou: { nome: "Não compareceu", padrao: false },
  cancelado: { nome: "Cancelado pela loja", padrao: true },
} as const;

export type TipoAviso = keyof typeof AVISOS;

export const avisoLigado = (cfg: { avisos: AvisosConfig }, t: TipoAviso) => cfg.avisos[t] ?? AVISOS[t].padrao;
