// Textos dos avisos. Na API oficial, cada `modelo` precisa existir e estar aprovado na Meta com o
// mesmo nome, idioma pt_BR e os parâmetros {{1}}, {{2}}... na ordem abaixo.

export type Aviso = { modelo: string; parametros: string[]; texto: string };

export const CORPOS = {
  agendamento_confirmado: "{{1}}, seu horário está marcado: {{2}}, placa {{3}}. Se precisar mudar ou cancelar: {{4}} .",
  lembrete_horario: "Oi, {{1}}! Passando pra lembrar do seu horário {{2}}, placa {{3}}. Podemos confirmar? Se precisar mudar: {{4}} .",
  veiculo_recebido: "{{1}}, {{2}} já está com a gente. A previsão é ficar pronto por volta das {{3}}. Acompanhe aqui: {{4}} .",
  vistoria_registrada: "{{1}}, fizemos a vistoria de entrada. Avarias anotadas: {{2}}. Registro completo: {{3}} .",
  lavagem_iniciada: "{{1}}, começamos a lavagem de {{2}}. Previsão de término: {{3}}. Acompanhe: {{4}} .",
  acabamento_iniciado: "Quase lá, {{1}}! {{2}} está no acabamento. Previsão: {{3}}.",
  carro_finalizado: "Finalizado, {{1}}! Já pode vir buscar {{2}}. {{3}} Detalhes: {{4}} .",
  servicos_alterados: "{{1}}, atualizamos seu atendimento: {{2}}. Novo total: {{3}}. Detalhes: {{4}} .",
  pagamento_recebido: "Recebemos {{1}} no {{2}}. {{3}} Obrigado!",
  avaliacao: "Valeu pela visita, {{1}}! Como ficou a lavagem? Conta pra gente em um toque: {{2}} .",
  nao_compareceu: "{{1}}, sentimos sua falta no horário {{2}}. Quer remarcar? É só responder aqui.",
  agendamento_cancelado: "{{1}}, precisamos cancelar seu horário {{2}}. Se quiser remarcar, é só responder aqui.",
  resumo_dia: "Resumo de {{1}}: {{2}} veículos entregues, {{3}} recebidos, {{4}} em despesas. Amanhã: {{5}} agendados.",
} as const;

const monta = (modelo: keyof typeof CORPOS, parametros: string[]): Aviso => ({
  modelo, parametros, texto: parametros.reduce<string>((t, p, i) => t.replaceAll(`{{${i + 1}}}`, () => p), CORPOS[modelo]),
});

const primeiro = (nome: string) => nome.trim().split(/\s+/)[0] || nome;
const url = (caminho: string) => (process.env.APP_URL || "http://localhost:3000").replace(/\/$/, "") + caminho;
export const linkOrdem = (token: string) => url(`/o/${token}`);

export type Base = { nome: string; placa: string; porte: string; token: string };
const seuVeiculo = (b: Base) => (b.porte === "moto" ? `sua moto ${b.placa}` : `seu carro ${b.placa}`);
const maiuscula = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

export const confirmado = (b: Base, quando: string) => monta("agendamento_confirmado", [primeiro(b.nome), quando, b.placa, linkOrdem(b.token)]);
export const lembrete = (b: Base, quando: string) => monta("lembrete_horario", [primeiro(b.nome), quando, b.placa, linkOrdem(b.token)]);
export const recebido = (b: Base, previsao: string) => monta("veiculo_recebido", [primeiro(b.nome), seuVeiculo(b), previsao, linkOrdem(b.token)]);
export const vistoria = (b: Base, avarias: string) =>
  monta("vistoria_registrada", [primeiro(b.nome), avarias.replace(/\s+/g, " ").trim().slice(0, 300) || "nenhuma", linkOrdem(b.token)]);
export const lavando = (b: Base, previsao: string) => monta("lavagem_iniciada", [primeiro(b.nome), seuVeiculo(b), previsao, linkOrdem(b.token)]);
export const acabamento = (b: Base, previsao: string) => monta("acabamento_iniciado", [primeiro(b.nome), maiuscula(seuVeiculo(b)), previsao]);
export const finalizado = (b: Base, aberto: string | null) =>
  monta("carro_finalizado", [primeiro(b.nome), seuVeiculo(b), aberto ? `Falta pagar ${aberto}.` : "Está tudo pago.", linkOrdem(b.token)]);
export const alterado = (b: Base, itens: string, total: string) => monta("servicos_alterados", [primeiro(b.nome), itens, total, linkOrdem(b.token)]);
export const pagamento = (valor: string, forma: string, aberto: string | null) =>
  monta("pagamento_recebido", [valor, forma, aberto ? `Ainda falta ${aberto}.` : "Está quitado."]);
export const avaliacao = (b: Base) => monta("avaliacao", [primeiro(b.nome), linkOrdem(b.token)]);
export const faltou = (b: Base, quando: string) => monta("nao_compareceu", [primeiro(b.nome), quando]);
export const cancelado = (b: Base, quando: string) => monta("agendamento_cancelado", [primeiro(b.nome), quando]);
export const resumoDia = (p: string[]) => monta("resumo_dia", p);
