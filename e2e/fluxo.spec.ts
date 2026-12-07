import { expect, test, type Page } from "@playwright/test";
import { createHmac } from "node:crypto";
import { createServer, type Server } from "node:http";

test.describe.configure({ mode: "serial" });

const FOTOS = process.env.CAPTURAS; // pasta para capturas de tela, opcional
const captura = async (p: Page, nome: string) => { if (FOTOS) await p.screenshot({ path: `${FOTOS}/${nome}.png`, fullPage: true }); };
/** Responde a janela de confirmação do app (e o motivo, se ela pedir). */
async function confirmar(p: Page, botao: string, motivo?: string) {
  const janela = p.getByRole("dialog");
  if (motivo) await janela.getByRole("textbox").fill(motivo);
  await janela.getByRole("button", { name: botao }).click();
  await expect(janela).toBeHidden();
}
const semEstouro = async (p: Page) => expect(await p.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);

async function entrar(p: Page, login: string) {
  await p.goto("/entrar");
  await p.getByLabel("Usuário").fill(login);
  await p.getByLabel("Senha").fill("senha-segura-1");
  await p.getByRole("button", { name: "Entrar" }).click();
  await expect(p).toHaveURL(/\/painel$/);
}

// Mercado Pago de mentira, acessado pelo contêiner
const mp = new Map<string, any>();
let srv: Server;
test.beforeAll(async () => {
  srv = createServer((req, res) => {
    let b = "";
    req.on("data", (d) => (b += d)).on("end", () => {
      const [, , , id, acao] = req.url!.split("/");
      if (!id) {
        const novo = `ORD${mp.size + 1}`;
        mp.set(novo, { id: novo, status: "action_required", ...JSON.parse(b), transactions: { payments: [{ id: "PAY", payment_method: { qr_code: `00020126br.gov.bcb.pix-${novo}`, ticket_url: "" } }] } });
      }
      const o = mp.get(id ?? `ORD${mp.size}`);
      if (acao === "cancel") o.status = "canceled";
      res.writeHead(id ? 200 : 201, { "content-type": "application/json" }).end(JSON.stringify(o));
    });
  });
  await new Promise<void>((ok) => srv.listen(3199, "0.0.0.0", ok));
});
test.afterAll(() => { srv.close(); });

let linkCliente = "";
const gancho = "/api/webhook/evolution?token=token-teste";
const zap = (id: string, texto: string, jid = "551187654321@s.whatsapp.net", nome = "Maria Silva") =>
  ({ event: "messages.upsert", data: { key: { id, fromMe: false, remoteJid: jid }, pushName: nome, message: { conversation: texto } } });

test("primeiro acesso exige o código e cria equipe e loja", async ({ page }) => {
  await page.goto("/painel");
  await expect(page).toHaveURL(/primeiro-acesso/);
  await page.getByLabel("Seu nome").fill("Dona Ana");
  await page.getByLabel("Usuário").fill("ana");
  await page.getByLabel(/Senha/).fill("senha-segura-1");
  await page.getByLabel("Código").fill("errado");
  await page.getByRole("button", { name: "Criar" }).click();
  await expect(page.getByText("Código de instalação incorreto.")).toBeVisible();
  await expect(page.getByLabel("Seu nome")).toHaveValue("Dona Ana"); // erro não apaga o formulário
  await page.getByLabel("Código").fill("codigo-teste");
  await page.getByRole("button", { name: "Criar" }).click();
  await expect(page).toHaveURL(/\/painel$/);

  await page.goto("/painel/config?aba=equipe");
  for (const [nome, login, papel] of [["Rui", "rui", "caixa"], ["Léo", "leo", "lavador"]]) {
    const f = page.locator("form").filter({ hasText: "Nova pessoa" });
    await f.getByLabel("Nome").fill(nome);
    await f.getByLabel("Usuário").fill(login);
    await f.getByLabel("Senha").fill("senha-segura-1");
    await f.getByLabel("Papel").selectOption(papel);
    await f.getByRole("button").click();
    await expect(page.getByText(login, { exact: true })).toBeVisible();
  }
  await page.goto("/painel/config?aba=loja");
  await page.getByLabel("Chave Pix").fill("+5511987654321");
  await page.getByLabel("Cidade (Pix)").fill("São Paulo");
  for (let i = 0; i < 7; i++) { // aberto o tempo todo, para o teste não depender da hora
    await page.locator(`[name=dia${i}]`).check();
    await page.locator(`[name=abre${i}]`).fill("00:00");
    await page.locator(`[name=fecha${i}]`).fill("23:59");
  }
  await page.getByLabel("WhatsApp da loja").fill("(11) 95555-0000");
  await page.getByRole("button", { name: "Salvar configurações" }).click();
  await expect(page.getByText("Configurações salvas.")).toBeVisible();
  await captura(page, "config");
});

test("site aberto leva para o WhatsApp e o formulário fica fechado", async ({ page }) => {
  await page.goto("/");
  await page.getByText("Hatch").click();
  await page.getByText("Lavagem completa").click();
  await page.getByRole("group", { name: "Dia" }).getByRole("button").nth(2).click();
  await page.getByRole("button", { name: "10:00" }).click();
  await expect(page.getByLabel("Placa")).toHaveCount(0);
  await page.route("https://wa.me/**", (r) => r.fulfill({ body: "ok" }));
  await page.getByRole("button", { name: "Confirmar no WhatsApp" }).click();
  await page.waitForURL(/wa\.me\/5511955550000/);
  expect(decodeURIComponent(page.url())).toContain("Quero agendar: Lavagem completa, hatch");
});

test("cliente entra pelo link do WhatsApp, se cadastra e agenda no celular", async ({ page, browser, request }) => {
  expect((await request.post(gancho, { data: zap("m1", "oi") })).status()).toBe(200);
  await entrar(page, "ana");
  await page.goto("/painel/simulador?numero=11987654321&nome=Maria+Silva");
  const link = page.getByRole("link", { name: /\/a\// });
  await expect(link).toBeVisible({ timeout: 30_000 });
  const url = (await link.getAttribute("href"))!;
  await captura(page, "simulador");
  await page.goto("/painel/whatsapp?c=5511987654321");
  await expect(page.getByText(/\/a\/•••/)).toBeVisible(); // a equipe não vê o link

  for (let i = 0; i < 3; i++) expect((await request.get(url)).status()).toBe(200); // prévias não gastam o link
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const cel = await ctx.newPage();
  await cel.goto("/minha");
  await expect(cel.getByRole("heading", { name: "Entre pelo WhatsApp" })).toBeVisible();
  await cel.goto(url);
  await expect(cel.getByText("final 4321")).toBeVisible();
  await captura(cel, "acesso");
  await cel.getByRole("button", { name: "Continuar como Maria" }).click();
  await expect(cel).toHaveURL(/cadastro/);
  await expect(cel.getByLabel("Seu nome")).toHaveValue("Maria Silva");
  await expect(cel.getByLabel("Quero receber promoções")).not.toBeChecked();
  await cel.getByLabel("Placa").fill("abc-1d2");
  await expect(cel.getByLabel("Placa")).toHaveValue("ABC1D2"); // máscara: maiúsculas, sem hífen na Mercosul
  await cel.getByText("Hatch").click();
  await expect(cel.getByText("Placa incompleta")).toBeVisible(); // avisa ao sair do campo, antes de enviar
  await captura(cel, "cadastro");
  await semEstouro(cel);
  await cel.getByRole("button", { name: "Concluir" }).click();
  await expect(cel).toHaveURL(/cadastro/); // placa incompleta não é enviada
  await cel.getByLabel("Placa").fill("abc1d23");
  await cel.getByRole("button", { name: "Concluir" }).click();
  await expect(cel.getByRole("heading", { name: "Oi, Maria" })).toBeVisible();

  const intruso = await (await browser.newContext()).newPage();
  await intruso.goto(url);
  await expect(intruso.getByText("já foi usado ou venceu")).toBeVisible();

  await cel.getByRole("link", { name: "Agendar lavagem" }).click();
  await cel.getByText("Lavagem completa").click();
  await cel.getByText("Cera", { exact: true }).click();
  await expect(cel.getByText("R$ 100,00")).toBeVisible();
  await cel.getByRole("group", { name: "Dia" }).getByRole("button").nth(2).click();
  await cel.getByRole("button", { name: "10:00" }).click();
  await captura(cel, "agendar");
  await semEstouro(cel);
  await cel.getByRole("button", { name: "Confirmar horário" }).click();
  await expect(cel.getByRole("heading", { name: "Seu horário está marcado." })).toBeVisible();
  linkCliente = cel.url();
  await cel.getByText("Mudar horário").click();
  await cel.getByRole("group", { name: "Dia" }).getByRole("button").nth(2).click();
  await cel.getByRole("button", { name: "11:00" }).click();
  await cel.getByRole("button", { name: "Salvar novo horário" }).click();
  await expect(cel.getByText("às 11:00")).toBeVisible();
  await semEstouro(cel);
  await cel.goto("/minha");
  await captura(cel, "minha");
  await semEstouro(cel);
  await cel.getByText("Meus dados").click();
  await cel.getByRole("button", { name: "Sair de todos" }).click();
  await confirmar(cel, "Sair de todos os aparelhos");
  await expect(cel.getByRole("heading", { name: "Entre pelo WhatsApp" })).toBeVisible();
});

test("celular: barra de baixo marca na hora e o menu lateral leva às outras telas", async ({ browser }) => {
  const cel = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
  await entrar(cel, "ana");
  const barra = cel.getByRole("navigation", { name: "Principal" });
  await expect(barra.getByRole("link")).toHaveText(["Pátio", "Agenda", "Caixa"]);
  await expect(cel.getByRole("link", { name: "Novo carro" })).toBeVisible();
  await captura(cel, "cel-patio");

  let soltar = () => {};
  const presa = new Promise<void>((ok) => (soltar = ok));
  await cel.route("**/painel/agenda**", async (r) => { await presa; await r.continue(); });
  await cel.route("**/painel/clientes**", async (r) => { await presa; await r.continue(); });
  await barra.getByRole("link", { name: "Agenda" }).click();
  await expect(barra.getByRole("link", { name: "Agenda" })).toHaveAttribute("aria-current", "page"); // marcado antes de a tela abrir
  await expect(barra.getByRole("link", { name: "Pátio" })).not.toHaveAttribute("aria-current", "page");
  expect(cel.url()).toMatch(/\/painel$/);
  soltar();
  await expect(cel).toHaveURL(/agenda/);
  await expect(cel.getByRole("link", { name: "Novo carro" })).toHaveCount(0); // só no Pátio

  await barra.getByRole("button", { name: "Menu" }).click();
  const gaveta = cel.getByRole("dialog", { name: "Menu" });
  await expect(gaveta.getByRole("link")).toHaveText(["Clientes", "WhatsApp", "Financeiro", "Configurações", "Minha conta"]);
  await expect.poll(async () => (await gaveta.boundingBox())!.x).toBeGreaterThan(180); // meia tela
  await captura(cel, "cel-menu");
  await cel.mouse.click(40, 400); // toque fora fecha
  await expect(gaveta).toBeHidden();
  await barra.getByRole("button", { name: "Menu" }).click();
  await gaveta.getByRole("link", { name: "Clientes" }).click();
  await expect(cel).toHaveURL(/clientes/);
  await expect(gaveta).toBeHidden();
  await captura(cel, "cel-clientes");
  await cel.goBack();
  await expect(barra.getByRole("link", { name: "Agenda" })).toHaveAttribute("aria-current", "page");
  await semEstouro(cel);
});

test("reserva: formulário do site funciona se o dono ligar", async ({ page, browser }) => {
  await entrar(page, "ana");
  await page.goto("/painel/config?aba=loja");
  await page.getByLabel(/Agendar no site sem WhatsApp/).check();
  await page.getByRole("button", { name: "Salvar configurações" }).click();
  await expect(page.getByText("Configurações salvas.")).toBeVisible();
  const p = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
  await p.goto("/agendar");
  await p.getByText("Moto").click();
  await p.getByText("Lavagem simples").click();
  await p.getByRole("group", { name: "Dia" }).getByRole("button").nth(4).click();
  await p.getByRole("button", { name: "09:00" }).click();
  await p.getByLabel("Nome").fill("Beto");
  await p.getByLabel("WhatsApp com DDD").fill("11911112222");
  await expect(p.getByLabel("WhatsApp com DDD")).toHaveValue("(11) 91111-2222");
  await p.getByLabel("Placa").fill("mto1a11");
  await expect(p.getByLabel("Placa")).toHaveValue("MTO1A11");
  await p.getByRole("button", { name: "Confirmar horário" }).click();
  await expect(p.getByRole("heading", { name: "Seu horário está marcado." })).toBeVisible();
});

test("recepção dá entrada, cobra e o lavador move o carro", async ({ page, browser }) => {
  await entrar(page, "rui");

  await page.getByRole("link", { name: "Novo carro" }).click();
  const placa = page.getByLabel("Placa"), zapNovo = page.getByLabel("WhatsApp");
  await placa.pressSequentially("abc1234");
  await expect(placa).toHaveValue("ABC-1234"); // placa antiga
  for (const k of ["ArrowLeft", "ArrowLeft", "Backspace", "9"]) await placa.press(k);
  await expect(placa).toHaveValue("ABC-1934"); // corrige no meio sem o cursor pular
  await zapNovo.pressSequentially("20988887777");
  await expect(page.getByText("O DDD 20 não existe.")).toBeVisible(); // avalia ao terminar, sem sair do campo
  await zapNovo.fill("");
  await zapNovo.pressSequentially("8598888777");
  await expect(page.getByText("Número incompleto")).toHaveCount(0); // ainda digitando
  await zapNovo.blur();
  await expect(page.getByText("Número incompleto")).toBeVisible();
  expect(await zapNovo.evaluate((e: HTMLInputElement) => e.checkValidity())).toBe(false);
  await zapNovo.press("End");
  await zapNovo.press("7");
  await expect(zapNovo).toHaveValue("(85) 98888-7777");
  await expect(page.getByText("Formato correto.")).toBeVisible();
  expect(await zapNovo.evaluate((e: HTMLInputElement) => e.checkValidity())).toBe(true);
  // enquanto digita a placa, aparecem os cadastros; tocar preenche tudo
  await placa.fill("");
  await placa.pressSequentially("abc1d");
  await expect(page.getByRole("option", { name: /ABC1D23.*Maria Silva/ })).toBeVisible();
  await captura(page, "sugestoes");
  await page.getByRole("option", { name: /ABC1D23.*Maria Silva/ }).click();
  await expect(placa).toHaveValue("ABC1D23");
  await expect(page.getByLabel("Cliente")).toHaveValue("Maria Silva");
  await expect(page.getByRole("listbox")).toHaveCount(0);
  await page.getByLabel("Placa").fill("ABC1D23");
  await expect(page.getByLabel("Cliente")).toHaveValue("Maria Silva"); // reconhece a placa
  await expect(page.getByText("Marcamos o da última vez: Lavagem completa + Cera.", { exact: false })).toBeVisible();
  await expect(page.getByRole("checkbox", { name: /Lavagem completa/ })).toBeChecked(); // repete o serviço da última visita
  await page.getByLabel("Placa").fill("XYZ9K88");
  await expect(page.getByLabel("Cliente")).toHaveValue(""); // não herda o cliente anterior
  await expect(page.getByRole("checkbox", { name: /Lavagem completa/ })).not.toBeChecked(); // nem o serviço dele
  // placa nova + cliente escolhido pelo nome = carro novo de cliente antigo
  await page.getByLabel("Cliente").pressSequentially("silv");
  await page.getByRole("option", { name: /Maria Silva/ }).first().click();
  await expect(page.getByLabel("Cliente")).toHaveValue("Maria Silva");
  await expect(page.locator("input[name=clienteId]")).toHaveValue(/^\d+$/);
  await expect(placa).toHaveValue("XYZ9K88"); // a placa digitada fica
  const clienteId = page.locator("input[name=clienteId]");
  await page.getByLabel("Cliente").fill("Maria da Silva");
  await expect(clienteId).toHaveValue(/^\d+$/); // corrigir o sobrenome mantém o cadastro
  await page.getByLabel("Cliente").fill("João Souza");
  await expect(clienteId).toHaveValue(""); // outra pessoa: a OS não vai para a Maria
  await expect(zapNovo).toHaveValue(""); // nem os avisos para o celular dela
  await page.getByText("SUV").click();
  await page.getByLabel("Cliente").fill("João Souza");
  await page.getByLabel("WhatsApp").fill("(11) 92222-3333");
  await page.getByLabel("Modelo").fill("Compass");
  await page.getByText("Lavagem simples").click();
  await captura(page, "novo");
  await page.getByRole("button", { name: /Dar entrada/ }).click();
  await expect(page).toHaveURL(/\/painel\/os\/\d+/);
  const os = page.url();

  const lav = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
  await entrar(lav, "leo");
  await expect(lav.getByText("R$")).toHaveCount(0); // lavador não vê valores
  await expect(lav.getByRole("link", { name: "Caixa" })).toHaveCount(0);
  await lav.goto("/painel/financeiro");
  await expect(lav).toHaveURL(/\/painel$/);
  await lav.goto(os);
  await lav.getByText("Antena").click();
  await lav.getByLabel("Avarias").fill("Risco na porta");
  await lav.getByRole("button", { name: "Salvar vistoria" }).click();
  await expect(lav.getByText("Vistoria salva.")).toBeVisible();
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
  await lav.locator("input[type=file]").first().setInputFiles({ name: "f.png", mimeType: "image/png", buffer: png });
  const img = lav.getByAltText("Foto de entrada");
  await expect(img).toBeVisible();
  expect((await lav.request.get((await img.getAttribute("src"))!)).headers()["content-type"]).toBe("image/jpeg");
  await expect(lav.getByText("R$")).toHaveCount(0);
  await semEstouro(lav);
  await captura(lav, "os-lavador");
  await lav.goto("/painel");
  await semEstouro(lav);
  // no celular, uma etapa por vez: abre na fila, onde está o carro
  const etapas = lav.getByRole("group", { name: "Etapas" });
  await expect(etapas.getByRole("button", { pressed: true })).toHaveText("1Fila");
  await expect(lav.getByRole("region", { name: "Lavando" })).toBeHidden();
  await lav.getByRole("button", { name: "Iniciar lavagem" }).click();
  await expect(etapas.getByRole("button", { name: /Lavando/ })).toHaveText("1Lavando");
  await etapas.getByRole("button", { name: /Lavando/ }).click();
  await lav.getByRole("button", { name: "Pronto", exact: true }).click();
  await etapas.getByRole("button", { name: /Pronto/ }).click();
  await expect(lav.getByRole("region", { name: "Pronto" }).getByText("XYZ 9K88")).toBeVisible();
  await lav.getByRole("button", { name: "Desfazer" }).click(); // toque errado: volta antes de o cliente ser avisado
  await expect(lav.getByText("Desfeito.", { exact: true })).toBeVisible();
  await etapas.getByRole("button", { name: /Lavando/ }).click();
  await expect(lav.getByRole("region", { name: "Lavando" }).getByText("XYZ 9K88")).toBeVisible();
  await lav.getByRole("button", { name: "Pronto", exact: true }).click();
  await etapas.getByRole("button", { name: /Pronto/ }).click();
  await expect(lav.getByRole("region", { name: "Pronto" }).getByText("XYZ 9K88")).toBeVisible();
  await captura(lav, "patio-celular");

  await page.goto("/painel");
  await page.getByLabel("Dinheiro na gaveta").fill("100"); // caixa fechado com carro no pátio: abre dali mesmo
  await page.getByRole("button", { name: "Abrir caixa" }).click();
  await expect(page.getByText("O caixa está fechado.", { exact: false })).toHaveCount(0);
  await captura(page, "patio");
  await page.getByRole("link", { name: "Receber", exact: true }).click();
  await expect(page.getByAltText("QR Code do Pix")).toHaveCount(0);
  const formas = page.getByRole("radiogroup", { name: "Forma de pagamento" });
  await formas.getByText("Pix").click();
  await expect(page.getByRole("button", { name: /^Receber/ })).toHaveCount(0); // com Mercado Pago, o registro à mão fica escondido
  await page.getByRole("button", { name: "Gerar e enviar no WhatsApp" }).click();
  await expect(page.getByAltText("QR Code do Pix")).toBeVisible();
  await expect(page.getByText(/Identificador: [A-Z0-9]{25}/)).toBeVisible();
  await captura(page, "os");
  // o link do cliente mostra em que etapa o carro está
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.getByRole("button", { name: "Copiar link do cliente" }).click();
  const linkOs = await page.evaluate(() => navigator.clipboard.readText());
  const cli = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
  await cli.goto(linkOs);
  await expect(cli.getByRole("list", { name: "Andamento" }).locator("[aria-current=step]")).toHaveText("Pronto");
  await semEstouro(cli);
  await captura(cli, "acompanhar");
  await page.goto("/painel/whatsapp?c=5511922223333"); // cada passo da equipe virou mensagem, com a foto da entrada
  for (const t of ["já está com a gente", "fizemos a vistoria", "começamos a lavagem de seu carro XYZ9K88","Já pode vir buscar seu carro XYZ9K88", "br.gov.bcb.pix"]) await expect(page.getByText(t)).toBeVisible();
  const midia = page.getByAltText("Foto da conversa");
  await expect(midia).toHaveCount(1);
  expect((await page.request.get((await midia.getAttribute("src"))!)).headers()["content-type"]).toBe("image/jpeg");
  await captura(page, "avisos");
  await page.goto(os);
  await expect(page.getByAltText("QR Code do Pix")).toBeVisible(); // volta com o Pix já escolhido
  await formas.getByText("Dinheiro").click(); // escolher a forma não registra nada
  await page.getByLabel("Valor a receber").fill("5,00");
  await page.getByRole("button", { name: "Receber R$ 5,00 em dinheiro" }).click();
  await expect(page.getByText("Recebido R$ 5,00 em dinheiro.")).toBeVisible();
  await expect(page.getByLabel("Valor a receber")).toHaveValue("50,00");
  await page.getByRole("button", { name: "Entregar" }).isVisible();
  await page.getByRole("button", { name: "Entregar" }).click();
  await confirmar(page, "Entregar");
  await expect(page.getByText(/Só o dono libera/)).toBeVisible();
  await page.goto(os);
  await expect.poll(() => mp.get("ORD1").status, { timeout: 30_000 }).toBe("canceled"); // o Pix do valor antigo morreu lá também
  await formas.getByText("Pix").click();
  await page.getByRole("button", { name: "Gerar Pix" }).click();
  await expect(page.getByText("Pix de R$ 50,00")).toBeVisible();
  await page.getByRole("button", { name: "Conferir agora" }).click();
  await expect(page.getByText("Ainda não consta pagamento.")).toBeVisible();
  await captura(page, "pix");
  // aviso sem assinatura válida não entra; com assinatura, dá baixa e a tela atualiza sozinha
  const ordem = [...mp.keys()].at(-1)!;
  Object.assign(mp.get(ordem), { status: "processed", status_detail: "accredited", total_paid_amount: "50.00" });
  const aviso = `/api/webhook/mercadopago?data.id=${ordem}&type=order`;
  expect((await page.request.post(aviso, { data: {} })).status()).toBe(401);
  const v1 = createHmac("sha256", "segredo-mp").update(`id:${ordem};request-id:r1;ts:1;`).digest("hex");
  expect((await page.request.post(aviso, { data: {}, headers: { "x-signature": `ts=1,v1=${v1}`, "x-request-id": "r1" } })).status()).toBe(200);
  await expect(page.getByText("Pago", { exact: true })).toBeVisible({ timeout: 15_000 });
  await page.getByRole("button", { name: "Entregar" }).click();
  await expect(page.getByText("Entregue", { exact: true })).toBeVisible();

  await page.goto("/painel/caixa");
  await expect(page.getByText(/Aberto por Rui, .* com R\$ 100,00/)).toBeVisible();
  await expect(page.getByText("Recebido em pix")).toBeVisible();
  await expect(page.getByText("Recebido em dinheiro")).toBeVisible(); // todos veem o dinheiro (sem fechamento às cegas)
  await page.getByText("Fechar caixa").first().click();
  await page.getByLabel("Dinheiro contado").fill("100");
  await page.getByRole("button", { name: "Fechar caixa" }).click();
  await confirmar(page, "Fechar caixa");
  await expect(page.getByText(/A contagem não bate com o sistema: faltam R\$ 5,00 \(esperado R\$ 105,00\)/)).toBeVisible(); // falta sem observação
  await page.getByLabel("Observação").fill("faltou 5 de troco");
  await page.getByRole("button", { name: "Fechar caixa" }).click();
  await confirmar(page, "Fechar caixa");
  await expect(page.getByText("Fechamentos recentes")).toBeVisible();
  await expect(page.getByRole("columnheader", { name: "Diferença" })).toBeVisible();
  await expect(page.getByText("O último fechamento deixou R$ 100,00 na gaveta.")).toBeVisible();

  await page.getByText("Lançar despesa").first().click();
  await page.getByLabel("Valor", { exact: true }).fill("20");
  await page.getByLabel("Pago com").selectOption("pix");
  await page.getByLabel("Descrição").fill("Cera errada");
  await page.getByRole("button", { name: "Lançar", exact: true }).click();
  await expect(page.getByText("Despesa lançada.")).toBeVisible();
});

test("WhatsApp: webhook autenticado, agente passa para a equipe e número oculto é atendido", async ({ page, request }) => {
  test.setTimeout(150_000);
  expect((await request.post("/api/webhook/evolution?token=x", { data: zap("w1", "oi") })).status()).toBe(401);
  expect((await request.post("/api/webhook/evolution", { data: zap("w1", "oi") })).status()).toBe(401);
  expect((await request.post(gancho, { data: zap("w1", "vocês consertam banco?") })).status()).toBe(200);
  expect((await request.post(gancho, { data: zap("w2", "oi", "777@lid", "Sem Número") })).status()).toBe(200);
  expect((await request.get("/api/webhook/oficial?hub.mode=subscribe&hub.verify_token=token-teste&hub.challenge=42")).status()).toBe(200);
  expect((await request.post("/api/webhook/oficial", { data: {} })).status()).toBe(401);
  const bruto = JSON.stringify({ entry: [] });
  expect((await request.post("/api/webhook/oficial", {
    data: Buffer.from(bruto), headers: { "content-type": "application/json", "x-hub-signature-256": "sha256=" + createHmac("sha256", "segredo-teste").update(bruto).digest("hex") },
  })).status()).toBe(200);

  await entrar(page, "rui");
  await page.goto("/painel/simulador"); // só o dono simula
  await expect(page).toHaveURL(/\/painel$/);
  await page.goto("/painel/whatsapp");
  await expect(page.getByRole("link", { name: /Maria Silva.*Responder/ })).toBeVisible({ timeout: 30_000 });
  await expect(page).toHaveTitle(/^\(1\) WhatsApp/, { timeout: 15_000 }); // quantos esperam, no título da aba
  await page.goto("/painel"); // em outra tela, um cliente novo chama: toca e avisa
  await expect(page).toHaveTitle(/^\(1\) Pátio/);
  const bia = "5511944445555@s.whatsapp.net"; // sem IA: a primeira mensagem recebe o link, a segunda chama a equipe
  expect((await request.post(gancho, { data: zap("w3", "oi", bia, "Bia") })).status()).toBe(200);
  await expect.poll(async () => (await page.request.get("/painel/whatsapp?c=5511944445555")).text(), { timeout: 30_000 }).toContain("/a/");
  expect((await request.post(gancho, { data: zap("w4", "quero falar com alguém", bia, "Bia") })).status()).toBe(200);
  await expect(page.getByText(/está esperando resposta no WhatsApp/)).toBeVisible({ timeout: 30_000 });
  await expect(page).toHaveTitle(/^\(2\) Pátio/);
  await page.getByRole("link", { name: "Responder" }).click();
  await expect(page).toHaveURL(/c=5511944445555/);
  await page.goto("/painel/whatsapp");
  await page.getByRole("link", { name: /Maria Silva.*Responder/ }).click();
  await expect(page.getByText("vou chamar alguém da equipe", { exact: false })).toBeVisible();
  await page.getByLabel("Resposta").fill("Oi Maria, consertamos não.");
  await page.getByRole("button", { name: "Enviar" }).click();
  await expect(page.getByText("Oi Maria, consertamos não.")).toBeVisible();
  await expect(page.getByText(/equipe, simulada/)).toBeVisible({ timeout: 30_000 });
  await captura(page, "whatsapp");
  await page.goto("/painel/whatsapp?c=wa%3A777%40lid");
  await expect(page.getByText(/\/a\/•••/)).toBeVisible({ timeout: 30_000 });
});

test("remarcar, cancelar pelo link e financeiro do dono", async ({ page, request }) => {
  await entrar(page, "ana");
  await page.goto("/painel/clientes?q=abc1d");
  await page.getByRole("link", { name: "Maria Silva" }).click();
  await expect(page.getByRole("heading", { name: "Maria Silva" })).toBeVisible();
  await page.getByRole("row", { name: /ABC1D23/ }).getByRole("link").click();
  await page.getByText("Remarcar").click();
  await page.getByRole("group", { name: "Dia" }).getByRole("button").nth(3).click();
  await page.getByRole("button", { name: "15:30" }).click();
  await page.getByRole("button", { name: "Salvar novo horário" }).click();
  await expect(page.getByText("Remarcado.")).toBeVisible();
  await page.goto(linkCliente);
  await expect(page.getByText("às 15:30")).toBeVisible();
  await page.getByRole("button", { name: "Cancelar horário" }).click();
  await confirmar(page, "Cancelar horário");
  await expect(page.getByRole("heading", { name: "Este horário foi cancelado." })).toBeVisible();

  await page.goto("/painel/financeiro");
  await expect(page.getByText("Recebido", { exact: true }).locator("..")).toContainText("R$ 55,00");
  await expect(page.getByText("Diferença de caixa", { exact: true }).locator("..")).toContainText("Faltou R$ 5,00");
  const despesa = page.getByRole("row", { name: /Cera errada/ });
  await expect(page.getByText("Resultado", { exact: true }).locator("..")).toContainText("R$ 30,00"); // 55 - 20 - 5
  await despesa.getByRole("button", { name: "Estornar" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Estornar" }).click(); // motivo é obrigatório: não envia vazio
  await expect(page.getByRole("dialog")).toBeVisible();
  await captura(page, "pergunta");
  await confirmar(page, "Estornar", "lançada errada");
  await expect(despesa.getByText("Estornado: lançada errada")).toBeVisible();
  await expect(page.getByText("Resultado", { exact: true }).locator("..")).toContainText("R$ 50,00");
  await captura(page, "financeiro");
  const csv = await page.request.get(await page.getByRole("link", { name: /CSV/ }).getAttribute("href") as string);
  expect(await csv.text()).toContain("receita;\"Lavagens\"");
  await page.goto("/painel/agenda");
  await captura(page, "agenda");
  // horário livre da agenda abre o novo carro já em "Agendar", com dia e hora marcados
  await page.getByRole("navigation", { name: "Dias" }).getByRole("link").nth(2).click(); // amanhã
  await expect(page).toHaveURL(/agenda\?data=/);
  const amanha = page.url();
  const vaga = page.getByRole("region", { name: "Horários livres" }).getByRole("link").first();
  const hora = (await vaga.textContent())!;
  await vaga.click();
  await expect(page).toHaveURL(new RegExp(`/painel/nova\\?data=.*&hora=${hora}`));
  await expect(page.getByRole("radio", { name: "Agendar" })).toBeChecked();
  await page.getByLabel("Placa").fill("QWE1R23");
  await page.getByText("Hatch").click();
  await page.getByLabel("Cliente").pressSequentially("joao sou");
  await expect(page.getByRole("option", { name: /João Souza/ })).toBeVisible(); // sem acento também acha
  await page.getByLabel("Cliente").fill("Teste Agenda");
  await page.getByText("Lavagem simples").click();
  await expect(page.getByRole("button", { name: hora, pressed: true })).toBeVisible();
  await page.getByRole("button", { name: /^Agendar:/ }).click();
  await expect(page).toHaveURL(/\/painel\/os\/\d+/);
  await expect(page.getByText(new RegExp(`Previsto: .* às ${hora}`))).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 }); // no celular, cartões em vez de tabela
  await page.goto(amanha);
  await expect(page.getByRole("listitem").filter({ hasText: "QWE 1R23" })).toBeVisible();
  await expect(page.getByRole("table")).toBeHidden();
  await semEstouro(page);
  await captura(page, "agenda-celular");
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto("/painel/config?aba=registro");
  await expect(page.getByText("Cliente (site)").first()).toBeVisible();

  // base de conhecimento: a loja escreve uma vez e o agente passa a achar, mesmo com outras palavras
  await page.goto("/painel/whatsapp");
  await page.getByRole("link", { name: /Base de conhecimento/ }).click();
  const nova = page.getByRole("region", { name: "Nova resposta" });
  await nova.getByLabel("Pergunta").fill("Vocês lavam motor?");
  await nova.getByLabel("Resposta").fill("Lavamos sim, com cuidado nas partes elétricas.");
  await nova.getByRole("button", { name: "Adicionar" }).click();
  await expect(page.getByText("Resposta salva", { exact: false })).toBeVisible();
  await expect(page.getByRole("region", { name: /Respostas cadastradas/ }).getByText("Vocês lavam motor?")).toBeVisible();
  await page.getByLabel("Pergunta de teste").fill("da pra lavar o motor?");
  await page.getByRole("button", { name: /Ver o que/ }).click();
  await expect(page.getByRole("region", { name: "Testar uma pergunta" }).getByText("Vocês lavam motor?")).toBeVisible();
  await captura(page, "conhecimento");

  // sem login, nada interno responde
  for (const u of ["/api/busca?q=maria", "/api/placa/ABC1D23","/api/fotos/1", "/api/midia/1", "/api/exportar?mes=2026-12", "/api/horarios?data=2026-12-10&ordem=1"]) expect((await request.get(u)).status(), u).toBe(401);
  expect((await request.get("/o/nao-existe")).status()).toBe(404);
  expect((await request.get("/api/fotos/1?o=" + linkCliente.split("/o/")[1])).status()).toBe(404); // token de outro atendimento não abre a foto
});
