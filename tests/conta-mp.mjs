// npm run conta-mp: diz se o MP_ACCESS_TOKEN do .env serve, sem mostrar o token e sem criar cobrança.
const t = process.env.MP_ACCESS_TOKEN ?? "";
const teste = process.env.MP_TESTE === "true";
const UUID = /^(APP_USR|TEST)-[0-9a-f]{8}-([0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

async function conferir() {
  if (!t) return "MP_ACCESS_TOKEN está vazio.";
  if (UUID.test(t)) return "Isto é a PUBLIC KEY, não o token. Copie o campo Access Token, que é mais comprido.";
  if (t.startsWith("TEST-")) return "Token TEST-, que a API de Orders recusa. Crie uma aplicação NOVA escolhendo API de Orders e, no ambiente Teste dela, copie o Access Token (começa com APP_USR-).";
  if (!t.startsWith("APP_USR-")) return "Não parece um Access Token do Mercado Pago (deveria começar com APP_USR-).";
  const r = await fetch("https://api.mercadopago.com/users/me", { headers: { Authorization: `Bearer ${t}` } });
  if (!r.ok) return `O Mercado Pago recusou o token (${r.status}). Copie de novo, inteiro.`;
  const c = await r.json();
  const deTeste = c.tags?.includes("test_user") || /^TEST/i.test(c.nickname ?? "") || /@testuser\.com$/i.test(c.email ?? "");
  if (c.site_id !== "MLB") return `A conta é de outro país (${c.site_id}). Crie o usuário de teste do Brasil.`;
  if (c.email && c.email === process.env.MP_EMAIL_PAGADOR) return "MP_EMAIL_PAGADOR é o e-mail da própria conta. Use outro.";
  if (deTeste) return teste ? "CERTO: usuário de teste. Rode: npm run ensaio -- pix" : "Usuário de teste, mas falta MP_TESTE=true.";
  return teste ? "Este token é da sua CONTA REAL. No topo da tela da aplicação, troque o ambiente para Teste e copie o Access Token de lá." : "CONTA REAL: as cobranças serão de verdade.";
}

console.log(await conferir().catch((e) => `Sem conexão com o Mercado Pago: ${e.message}`));
