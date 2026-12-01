CREATE TYPE "public"."forma" AS ENUM('dinheiro', 'pix', 'debito', 'credito');--> statement-breakpoint
CREATE TYPE "public"."origem" AS ENUM('balcao', 'site');--> statement-breakpoint
CREATE TYPE "public"."papel" AS ENUM('dono', 'caixa', 'lavador');--> statement-breakpoint
CREATE TYPE "public"."porte" AS ENUM('moto', 'hatch', 'seda', 'suv', 'picape');--> statement-breakpoint
CREATE TYPE "public"."status_ordem" AS ENUM('agendado', 'aguardando', 'lavando', 'acabamento', 'pronto', 'entregue', 'cancelado', 'faltou');--> statement-breakpoint
CREATE TYPE "public"."status_mensagem" AS ENUM('fila', 'enviando', 'enviada', 'simulada', 'erro', 'expirada', 'recebida');--> statement-breakpoint
CREATE TYPE "public"."tipo_lancamento" AS ENUM('receita', 'despesa', 'suprimento', 'sangria');--> statement-breakpoint
CREATE TABLE "auditoria" (
	"id" serial PRIMARY KEY NOT NULL,
	"usuario_id" integer,
	"acao" text NOT NULL,
	"alvo" text DEFAULT '' NOT NULL,
	"detalhes" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "bloqueios" (
	"data" date PRIMARY KEY NOT NULL,
	"motivo" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "caixas" (
	"id" serial PRIMARY KEY NOT NULL,
	"aberto_por" integer NOT NULL,
	"aberto_em" timestamp with time zone DEFAULT now() NOT NULL,
	"inicial_cents" integer NOT NULL,
	"fechado_por" integer,
	"fechado_em" timestamp with time zone,
	"esperado_cents" integer,
	"contado_cents" integer,
	"obs" text DEFAULT '' NOT NULL
);
--> statement-breakpoint
CREATE TABLE "clientes" (
	"id" serial PRIMARY KEY NOT NULL,
	"nome" text NOT NULL,
	"telefone" text,
	"obs" text DEFAULT '' NOT NULL,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "clientes_telefone_unique" UNIQUE("telefone")
);
--> statement-breakpoint
CREATE TABLE "config" (
	"id" integer PRIMARY KEY DEFAULT 1 NOT NULL,
	"nome" text DEFAULT 'LavaFL' NOT NULL,
	"telefone" text DEFAULT '' NOT NULL,
	"endereco" text DEFAULT '' NOT NULL,
	"telefone_dono" text DEFAULT '' NOT NULL,
	"boxes" integer DEFAULT 2 NOT NULL,
	"intervalo_min" integer DEFAULT 30 NOT NULL,
	"antecedencia_min" integer DEFAULT 60 NOT NULL,
	"dias_agenda" integer DEFAULT 14 NOT NULL,
	"lembrete_horas" integer DEFAULT 3 NOT NULL,
	"horarios" jsonb NOT NULL,
	"desconto_max_pct" integer DEFAULT 10 NOT NULL,
	"taxa_debito" integer DEFAULT 0 NOT NULL,
	"taxa_credito" integer DEFAULT 0 NOT NULL,
	"pix_chave" text DEFAULT '' NOT NULL,
	"pix_cidade" text DEFAULT '' NOT NULL,
	"bot_ativo" boolean DEFAULT true NOT NULL,
	"pedir_avaliacao" boolean DEFAULT true NOT NULL
);
--> statement-breakpoint
CREATE TABLE "conversas" (
	"telefone" text PRIMARY KEY NOT NULL,
	"nome" text DEFAULT '' NOT NULL,
	"bot_pausado_ate" timestamp with time zone,
	"aguardando_humano" boolean DEFAULT false NOT NULL,
	"ultima_em" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "fotos" (
	"id" serial PRIMARY KEY NOT NULL,
	"ordem_id" integer NOT NULL,
	"tipo" text NOT NULL,
	"arquivo" text NOT NULL,
	"usuario_id" integer,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "lancamentos" (
	"id" serial PRIMARY KEY NOT NULL,
	"tipo" "tipo_lancamento" NOT NULL,
	"categoria" text NOT NULL,
	"descricao" text DEFAULT '' NOT NULL,
	"valor_cents" integer NOT NULL,
	"taxa_cents" integer DEFAULT 0 NOT NULL,
	"forma" "forma" NOT NULL,
	"data" date NOT NULL,
	"ordem_id" integer,
	"caixa_id" integer,
	"usuario_id" integer NOT NULL,
	"estornado_em" timestamp with time zone,
	"estorno_motivo" text DEFAULT '' NOT NULL,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "mensagens" (
	"id" serial PRIMARY KEY NOT NULL,
	"telefone" text NOT NULL,
	"ordem_id" integer,
	"direcao" text NOT NULL,
	"texto" text NOT NULL,
	"modelo" text,
	"parametros" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"chave" text,
	"externo_id" text,
	"status" "status_mensagem" NOT NULL,
	"tentativas" integer DEFAULT 0 NOT NULL,
	"proxima_em" timestamp with time zone DEFAULT now() NOT NULL,
	"erro" text DEFAULT '' NOT NULL,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	"enviada_em" timestamp with time zone,
	CONSTRAINT "mensagens_chave_unique" UNIQUE("chave"),
	CONSTRAINT "mensagens_externoId_unique" UNIQUE("externo_id")
);
--> statement-breakpoint
CREATE TABLE "ordem_itens" (
	"id" serial PRIMARY KEY NOT NULL,
	"ordem_id" integer NOT NULL,
	"servico_id" integer NOT NULL,
	"descricao" text NOT NULL,
	"preco_cents" integer NOT NULL,
	"duracao_min" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "ordens" (
	"id" serial PRIMARY KEY NOT NULL,
	"token" uuid DEFAULT gen_random_uuid() NOT NULL,
	"cliente_id" integer NOT NULL,
	"veiculo_id" integer NOT NULL,
	"porte" "porte" NOT NULL,
	"status" "status_ordem" NOT NULL,
	"origem" "origem" NOT NULL,
	"inicio_previsto" timestamp with time zone NOT NULL,
	"duracao_min" integer NOT NULL,
	"subtotal_cents" integer NOT NULL,
	"desconto_cents" integer DEFAULT 0 NOT NULL,
	"desconto_motivo" text DEFAULT '' NOT NULL,
	"total_cents" integer NOT NULL,
	"obs" text DEFAULT '' NOT NULL,
	"responsavel_id" integer,
	"vistoria" jsonb,
	"confirmado_em" timestamp with time zone,
	"checkin_em" timestamp with time zone,
	"inicio_em" timestamp with time zone,
	"pronto_em" timestamp with time zone,
	"entregue_em" timestamp with time zone,
	"cancelado_em" timestamp with time zone,
	"cancelado_motivo" text DEFAULT '' NOT NULL,
	"nota" integer,
	"nota_texto" text DEFAULT '' NOT NULL,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ordens_token_unique" UNIQUE("token")
);
--> statement-breakpoint
CREATE TABLE "servico_precos" (
	"servico_id" integer NOT NULL,
	"porte" "porte" NOT NULL,
	"preco_cents" integer NOT NULL,
	"duracao_min" integer NOT NULL,
	CONSTRAINT "servico_precos_servico_id_porte_pk" PRIMARY KEY("servico_id","porte")
);
--> statement-breakpoint
CREATE TABLE "servicos" (
	"id" serial PRIMARY KEY NOT NULL,
	"nome" text NOT NULL,
	"descricao" text DEFAULT '' NOT NULL,
	"adicional" boolean DEFAULT false NOT NULL,
	"online" boolean DEFAULT true NOT NULL,
	"ativo" boolean DEFAULT true NOT NULL,
	"ordem" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sessoes" (
	"token_hash" text PRIMARY KEY NOT NULL,
	"usuario_id" integer NOT NULL,
	"expira_em" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "usuarios" (
	"id" serial PRIMARY KEY NOT NULL,
	"nome" text NOT NULL,
	"login" text NOT NULL,
	"senha_hash" text NOT NULL,
	"papel" "papel" NOT NULL,
	"ativo" boolean DEFAULT true NOT NULL,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "usuarios_login_unique" UNIQUE("login")
);
--> statement-breakpoint
CREATE TABLE "veiculos" (
	"id" serial PRIMARY KEY NOT NULL,
	"placa" text NOT NULL,
	"porte" "porte" NOT NULL,
	"modelo" text DEFAULT '' NOT NULL,
	"cor" text DEFAULT '' NOT NULL,
	"cliente_id" integer,
	CONSTRAINT "veiculos_placa_unique" UNIQUE("placa")
);
--> statement-breakpoint
ALTER TABLE "auditoria" ADD CONSTRAINT "auditoria_usuario_id_usuarios_id_fk" FOREIGN KEY ("usuario_id") REFERENCES "public"."usuarios"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "caixas" ADD CONSTRAINT "caixas_aberto_por_usuarios_id_fk" FOREIGN KEY ("aberto_por") REFERENCES "public"."usuarios"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "caixas" ADD CONSTRAINT "caixas_fechado_por_usuarios_id_fk" FOREIGN KEY ("fechado_por") REFERENCES "public"."usuarios"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fotos" ADD CONSTRAINT "fotos_ordem_id_ordens_id_fk" FOREIGN KEY ("ordem_id") REFERENCES "public"."ordens"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fotos" ADD CONSTRAINT "fotos_usuario_id_usuarios_id_fk" FOREIGN KEY ("usuario_id") REFERENCES "public"."usuarios"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lancamentos" ADD CONSTRAINT "lancamentos_ordem_id_ordens_id_fk" FOREIGN KEY ("ordem_id") REFERENCES "public"."ordens"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lancamentos" ADD CONSTRAINT "lancamentos_caixa_id_caixas_id_fk" FOREIGN KEY ("caixa_id") REFERENCES "public"."caixas"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lancamentos" ADD CONSTRAINT "lancamentos_usuario_id_usuarios_id_fk" FOREIGN KEY ("usuario_id") REFERENCES "public"."usuarios"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mensagens" ADD CONSTRAINT "mensagens_ordem_id_ordens_id_fk" FOREIGN KEY ("ordem_id") REFERENCES "public"."ordens"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ordem_itens" ADD CONSTRAINT "ordem_itens_ordem_id_ordens_id_fk" FOREIGN KEY ("ordem_id") REFERENCES "public"."ordens"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ordem_itens" ADD CONSTRAINT "ordem_itens_servico_id_servicos_id_fk" FOREIGN KEY ("servico_id") REFERENCES "public"."servicos"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ordens" ADD CONSTRAINT "ordens_cliente_id_clientes_id_fk" FOREIGN KEY ("cliente_id") REFERENCES "public"."clientes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ordens" ADD CONSTRAINT "ordens_veiculo_id_veiculos_id_fk" FOREIGN KEY ("veiculo_id") REFERENCES "public"."veiculos"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ordens" ADD CONSTRAINT "ordens_responsavel_id_usuarios_id_fk" FOREIGN KEY ("responsavel_id") REFERENCES "public"."usuarios"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "servico_precos" ADD CONSTRAINT "servico_precos_servico_id_servicos_id_fk" FOREIGN KEY ("servico_id") REFERENCES "public"."servicos"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sessoes" ADD CONSTRAINT "sessoes_usuario_id_usuarios_id_fk" FOREIGN KEY ("usuario_id") REFERENCES "public"."usuarios"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "veiculos" ADD CONSTRAINT "veiculos_cliente_id_clientes_id_fk" FOREIGN KEY ("cliente_id") REFERENCES "public"."clientes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "auditoria_criado_em_index" ON "auditoria" USING btree ("criado_em");--> statement-breakpoint
CREATE UNIQUE INDEX "um_caixa_aberto" ON "caixas" USING btree ((1)) WHERE "caixas"."fechado_em" is null;--> statement-breakpoint
CREATE INDEX "fotos_ordem_id_index" ON "fotos" USING btree ("ordem_id");--> statement-breakpoint
CREATE INDEX "lancamentos_data_index" ON "lancamentos" USING btree ("data");--> statement-breakpoint
CREATE INDEX "lancamentos_ordem_id_index" ON "lancamentos" USING btree ("ordem_id");--> statement-breakpoint
CREATE INDEX "lancamentos_caixa_id_index" ON "lancamentos" USING btree ("caixa_id");--> statement-breakpoint
CREATE INDEX "mensagens_telefone_criado_em_index" ON "mensagens" USING btree ("telefone","criado_em");--> statement-breakpoint
CREATE INDEX "mensagens_status_proxima_em_index" ON "mensagens" USING btree ("status","proxima_em");--> statement-breakpoint
CREATE INDEX "ordem_itens_ordem_id_index" ON "ordem_itens" USING btree ("ordem_id");--> statement-breakpoint
CREATE INDEX "ordens_status_index" ON "ordens" USING btree ("status");--> statement-breakpoint
CREATE INDEX "ordens_inicio_previsto_index" ON "ordens" USING btree ("inicio_previsto");--> statement-breakpoint
CREATE INDEX "ordens_cliente_id_index" ON "ordens" USING btree ("cliente_id");--> statement-breakpoint
CREATE INDEX "ordens_entregue_em_index" ON "ordens" USING btree ("entregue_em");