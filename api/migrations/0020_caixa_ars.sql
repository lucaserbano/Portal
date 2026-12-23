-- Caixa da Ars lida pelo GitHub Actions (só adições)
-- Texto da mensagem: só entre a leitura e a entrega ao carteiro. É apagado quando ele termina, ou em 5 dias.
ALTER TABLE mail_seen ADD COLUMN text TEXT NOT NULL DEFAULT '';
-- 1 = o carteiro conseguiu ler o Gmail nesta execução
ALTER TABLE agent_runs ADD COLUMN gmail_ok INTEGER NOT NULL DEFAULT 0;
