CREATE TYPE "public"."status_cobranca" AS ENUM('ativa', 'paga', 'cancelada');--> statement-breakpoint
CREATE TABLE "acessos" (
	"token_hash" text PRIMARY KEY NOT NULL,
	"contato" text NOT NULL,
	"expira_em" timestamp with time zone NOT NULL,
	"usado_em" timestamp with time zone,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "cobrancas" (
	"id" serial PRIMARY KEY NOT NULL,
	"ordem_id" integer NOT NULL,
	"txid" text NOT NULL,
	"valor_cents" integer NOT NULL,
	"codigo" text NOT NULL,
	"status" "status_cobranca" DEFAULT 'ativa' NOT NULL,
	"origem" text NOT NULL,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "cobrancas_txid_unique" UNIQUE("txid")
);
--> statement-breakpoint
CREATE TABLE "sessoes_cliente" (
	"token_hash" text PRIMARY KEY NOT NULL,
	"contato" text NOT NULL,
	"expira_em" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "clientes" ADD COLUMN "telefone_informado" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "clientes" ADD COLUMN "aceita_promo" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "clientes" ADD COLUMN "aceita_promo_em" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "config" ADD COLUMN "whatsapp_loja" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "config" ADD COLUMN "formulario_publico" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "config" ADD COLUMN "avisos" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "config" ADD COLUMN "agente_nome" text DEFAULT 'Nina' NOT NULL;--> statement-breakpoint
ALTER TABLE "config" ADD COLUMN "agente_instrucoes" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "conversas" ADD COLUMN "wa_id" text;--> statement-breakpoint
ALTER TABLE "conversas" ADD COLUMN "cliente_id" integer;--> statement-breakpoint
ALTER TABLE "conversas" ADD COLUMN "motivo_humano" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "conversas" ADD COLUMN "responder_em" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "conversas" ADD COLUMN "tentativas" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "mensagens" ADD COLUMN "midia" text;--> statement-breakpoint
ALTER TABLE "mensagens" ADD COLUMN "autor" text DEFAULT 'sistema' NOT NULL;--> statement-breakpoint
ALTER TABLE "cobrancas" ADD CONSTRAINT "cobrancas_ordem_id_ordens_id_fk" FOREIGN KEY ("ordem_id") REFERENCES "public"."ordens"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "acessos_contato_index" ON "acessos" USING btree ("contato");--> statement-breakpoint
CREATE INDEX "cobrancas_ordem_id_index" ON "cobrancas" USING btree ("ordem_id");--> statement-breakpoint
CREATE UNIQUE INDEX "uma_cobranca_ativa" ON "cobrancas" USING btree ("ordem_id") WHERE "cobrancas"."status" = 'ativa';--> statement-breakpoint
CREATE INDEX "sessoes_cliente_contato_index" ON "sessoes_cliente" USING btree ("contato");--> statement-breakpoint
ALTER TABLE "conversas" ADD CONSTRAINT "conversas_cliente_id_clientes_id_fk" FOREIGN KEY ("cliente_id") REFERENCES "public"."clientes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "conversas_responder_em_index" ON "conversas" USING btree ("responder_em");--> statement-breakpoint
ALTER TABLE "conversas" ADD CONSTRAINT "conversas_waId_unique" UNIQUE("wa_id");