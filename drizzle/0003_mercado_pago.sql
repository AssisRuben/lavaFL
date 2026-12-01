DROP INDEX "uma_cobranca_ativa";--> statement-breakpoint
ALTER TABLE "cobrancas" ALTER COLUMN "status" SET DATA TYPE text;--> statement-breakpoint
ALTER TABLE "cobrancas" ALTER COLUMN "status" SET DEFAULT 'ativa';--> statement-breakpoint
ALTER TABLE "lancamentos" ALTER COLUMN "usuario_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "cobrancas" ADD COLUMN "provedor" text DEFAULT 'estatico' NOT NULL;--> statement-breakpoint
ALTER TABLE "cobrancas" ADD COLUMN "mp_order_id" text;--> statement-breakpoint
ALTER TABLE "cobrancas" ADD COLUMN "ticket_url" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "cobrancas" ADD COLUMN "expira_em" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "cobrancas" ADD COLUMN "mp_encerrada" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "config" ADD COLUMN "taxa_pix" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "lancamentos" ADD COLUMN "cobranca_id" integer;--> statement-breakpoint
ALTER TABLE "lancamentos" ADD CONSTRAINT "lancamentos_cobranca_id_cobrancas_id_fk" FOREIGN KEY ("cobranca_id") REFERENCES "public"."cobrancas"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "cobrancas_provedor_mp_encerrada_index" ON "cobrancas" USING btree ("provedor","mp_encerrada");--> statement-breakpoint
CREATE UNIQUE INDEX "uma_cobranca_ativa" ON "cobrancas" USING btree ("ordem_id") WHERE "cobrancas"."status" in ('ativa', 'criando');--> statement-breakpoint
ALTER TABLE "cobrancas" ADD CONSTRAINT "cobrancas_mpOrderId_unique" UNIQUE("mp_order_id");--> statement-breakpoint
ALTER TABLE "lancamentos" ADD CONSTRAINT "lancamentos_cobrancaId_unique" UNIQUE("cobranca_id");--> statement-breakpoint
DROP TYPE "public"."status_cobranca";