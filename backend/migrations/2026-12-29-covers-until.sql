-- Avaliação passa a saber QUAL abastecimento ela cobre.
-- Rodar ANTES de subir o código novo (o código antigo ignora a coluna).
-- NULL = avaliação antiga: continua valendo a regra anterior (created_at).
ALTER TABLE reports ADD COLUMN covers_until TIMESTAMP NULL DEFAULT NULL;
ALTER TABLE service_reviews ADD COLUMN covers_until TIMESTAMP NULL DEFAULT NULL;
