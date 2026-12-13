-- Conexão com a Meta (Instagram orgânico + Meta Ads) e relatório do cliente (só adições)
ALTER TABLE clients ADD COLUMN ig_user_id TEXT;      -- conta do Instagram (id da Graph API)
ALTER TABLE clients ADD COLUMN ig_username TEXT;     -- @ da conta escolhida (só para mostrar)
ALTER TABLE clients ADD COLUMN ad_account_id TEXT;   -- conta de anúncios (act_…)
ALTER TABLE clients ADD COLUMN ad_account_name TEXT;
ALTER TABLE clients ADD COLUMN report_token TEXT;    -- link /r/<token> do relatório

-- Números já buscados na Meta (evita estourar o limite da API) e relatórios do mês congelados
-- key: "m:<desde>:<até>" (métricas de um período) · "report:AAAA-MM" (relatório mensal, não expira)
CREATE TABLE meta_cache (
  client_id TEXT NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  key TEXT NOT NULL,
  json TEXT NOT NULL,
  fetched_at INTEGER NOT NULL,
  PRIMARY KEY (client_id, key)
);
