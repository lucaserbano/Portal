-- Legenda no roteiro + aprovação de temas e posts pelo cliente (só adições)

ALTER TABLE scripts ADD COLUMN caption TEXT NOT NULL DEFAULT '';
ALTER TABLE scripts ADD COLUMN hashtags TEXT NOT NULL DEFAULT '';

-- Última resposta do cliente sobre o tema/post (aprovado ou não + ajuste pedido)
ALTER TABLE themes ADD COLUMN client_ok INTEGER;          -- NULL = sem resposta, 1 = aprovado, 0 = não aprovado
ALTER TABLE themes ADD COLUMN client_note TEXT NOT NULL DEFAULT '';
ALTER TABLE themes ADD COLUMN client_at INTEGER;
ALTER TABLE themes ADD COLUMN client_kind TEXT;           -- temas | posts

-- Pedido de aprovação: link secreto /a/<token>
-- items_json: [{ id (tema), title }] (cópia do que foi enviado; o resto vem do tema na hora)
-- response_json: { items: { <id>: { ok, note } }, general }
CREATE TABLE approvals (
  id TEXT PRIMARY KEY,
  client_id TEXT NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  token TEXT NOT NULL UNIQUE,
  kind TEXT NOT NULL,
  title TEXT NOT NULL,
  intro TEXT NOT NULL DEFAULT '',
  items_json TEXT NOT NULL DEFAULT '[]',
  response_json TEXT,
  responded_at INTEGER,
  closed_at INTEGER,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_approvals_client ON approvals(client_id, created_at);

-- anti-spam: envios por IP
CREATE TABLE approval_sends (
  approval_id TEXT NOT NULL,
  ip_hash TEXT NOT NULL,
  at INTEGER NOT NULL
);
CREATE INDEX idx_approval_sends ON approval_sends(approval_id, ip_hash, at);
