# LavaFL

Gestão de lava-jato: agendamento, pátio, caixa, financeiro e WhatsApp. Next.js + PostgreSQL.

## Rodar no computador

```
npm install
copy .env.example .env
npm run db        # Postgres em contêiner, porta 5433
npm run dev       # http://localhost:3000
```

O banco é criado e atualizado sozinho na partida. O primeiro acesso, em `/entrar`, cria o usuário do dono.

- Cliente: `/agendar`
- Equipe: `/painel`

## Testes

```
npm test                                  # regras, contra Postgres real (npm run db antes)
docker build -t lavafl . && npm run e2e   # telas, contra a imagem de produção
```

Mudou `src/db/schema.ts`? Rode `npm run migracao` e guarde o arquivo gerado em `drizzle/`.

## Instalar na VPS

1. Copie o projeto e crie o `.env` a partir do `.env.example`: `POSTGRES_PASSWORD` e `WEBHOOK_TOKEN` (só letras e números, longos), `SETUP_CODIGO` e `APP_URL=https://seu-dominio`.
2. `docker compose up -d --build`
3. Aponte o proxy HTTPS para `127.0.0.1:3010`. No Caddy:
   ```
   seu-dominio {
     reverse_proxy 127.0.0.1:3010
   }
   ```
4. Acesse `/entrar` e crie o dono.

Backup diário (cron):
```
docker compose exec -T db pg_dump -U lavafl -Fc lavafl > backup-$(date +%F).dump
docker compose cp app:/dados/uploads ./backup-fotos
```
Copie os arquivos para fora da VPS.

## WhatsApp

`WHATSAPP_PROVEDOR` escolhe o modo; depois de mudar, `docker compose up -d`.

- **simulado**: registra as mensagens, não envia.
- **evolution** (v2): preencha `EVOLUTION_URL`, `EVOLUTION_INSTANCIA`, `EVOLUTION_APIKEY`. Na instância, cadastre o webhook `https://seu-dominio/api/webhook/evolution?token=WEBHOOK_TOKEN` com o evento `MESSAGES_UPSERT`, um único endereço (sem "webhook by events").
- **oficial** (Meta): preencha as variáveis `META_*`. Webhook `https://seu-dominio/api/webhook/oficial`, token de verificação = `WEBHOOK_TOKEN`, campo `messages`. Crie na Meta os modelos de `src/lib/whatsapp/modelos.ts` com os mesmos nomes, em pt_BR.

Sem WhatsApp, teste tudo em `/painel/simulador` (modo simulado, usuário dono).

## Mercado Pago (Pix com baixa automática)

1. Em mercadopago.com.br/developers, crie uma aplicação para **Checkout Transparente com API de Orders** e cadastre uma chave Pix na conta.
2. No `.env`: `MP_ACCESS_TOKEN`, `MP_EMAIL_PAGADOR` (não use o e-mail da própria conta). Para testar, a API de Orders recusa tokens `TEST-`: numa aplicação criada com API de Orders, selecione o ambiente **Teste** e copie o Access Token dela (`APP_USR-`), com `MP_TESTE=true`. Confira com `npm run conta-mp` e rode `npm run ensaio -- pix`.
3. Com domínio público: em Webhooks, cadastre `https://seu-dominio/api/webhook/mercadopago` com o evento **Order** e copie o segredo para `MP_WEBHOOK_SEGREDO`.

No computador o webhook não chega; o sistema consulta o Mercado Pago a cada 10 segundos e dá baixa do mesmo jeito. O conteúdo do aviso nunca é usado: toda baixa vem de uma consulta à API. Estornar um Pix do Mercado Pago devolve o dinheiro ao cliente.

Sem token, o Pix usa a chave cadastrada em Configurações e a baixa é manual.

## Agente de atendimento

Defina `OPENAI_API_KEY` (ou `ANTHROPIC_API_KEY`). `IA_MODELO` troca o modelo. Sem chave ou com a API fora do ar, o sistema envia o link de acesso e chama a equipe.

- `src/lib/agente/mcp.ts`: ferramentas MCP, presas ao contato da conversa. `ia.ts`: conexão com a OpenAI ou a Anthropic. Ferramenta nova nunca deve receber telefone ou cliente como parâmetro.
- `src/lib/agente/index.ts`: regras do atendimento. `src/lib/agente/voz.ts`: jeito de escrever.
- Nome e orientações da loja ficam em Configurações, Loja.

## Acesso do cliente

O link enviado no WhatsApp (`/a/...`) vale 30 minutos e uma vez; o aparelho fica conectado por 90 dias em `/minha`. Os links dos avisos (`/o/...`) abrem só aquele atendimento. Quem tem o número oculto é reconhecido pelo identificador do WhatsApp.

## Para depois

NFS-e, comissão por lavador, planos mensais e pacotes, fidelidade e reativação, estoque, frotas.
