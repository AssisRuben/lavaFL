CREATE TABLE "conhecimento" (
	"id" serial PRIMARY KEY NOT NULL,
	"pergunta" text NOT NULL,
	"resposta" text DEFAULT '' NOT NULL,
	"vezes" integer DEFAULT 0 NOT NULL,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	"atualizado_em" timestamp with time zone DEFAULT now() NOT NULL
);
