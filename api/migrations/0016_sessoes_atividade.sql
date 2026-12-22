-- Aparelhos conectados e registro de atividade (só adições)

ALTER TABLE sessions ADD COLUMN last_seen_at INTEGER;   -- última vez que o aparelho usou o portal

-- Quem fez o quê. Nunca guarda conteúdo nem os códigos dos links dos clientes.
CREATE TABLE activity (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at INTEGER NOT NULL,
  actor TEXT NOT NULL,        -- dono | claude | cliente
  route TEXT NOT NULL,        -- ex.: PATCH /tasks/:id
  entity TEXT NOT NULL,       -- ex.: tasks, themes, forms
  entity_id TEXT
);
CREATE INDEX idx_activity_at ON activity(at);
CREATE INDEX idx_activity_entity ON activity(entity, entity_id, at);
