ALTER TABLE "config" ALTER COLUMN "nome" SET DEFAULT 'Mino''s Lava Jato';--> statement-breakpoint
-- Só troca o nome de quem ainda usa o padrão antigo; um nome posto em Configurações fica.
UPDATE "config" SET "nome" = 'Mino''s Lava Jato' WHERE "nome" = 'LavaFL';
