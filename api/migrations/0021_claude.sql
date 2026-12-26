-- Claude dentro do site (só adições)

CREATE TABLE ai_chats (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  model TEXT NOT NULL,               -- fica o mesmo até o fim da conversa
  version TEXT NOT NULL,             -- instruções e ferramentas com que ela começou
  busy_until INTEGER NOT NULL DEFAULT 0,  -- um passo de cada vez
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX idx_ai_chats_updated ON ai_chats(updated_at);

-- Mensagens como foram e voltaram do Claude: só se acrescenta, nunca se edita
CREATE TABLE ai_messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  chat_id TEXT NOT NULL REFERENCES ai_chats(id) ON DELETE CASCADE,
  role TEXT NOT NULL,                -- user | assistant
  content_json TEXT NOT NULL,
  typed INTEGER NOT NULL DEFAULT 0,  -- 1 = escrita pelo dono (0 = resultado de ferramenta ou resposta)
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_ai_messages_chat ON ai_messages(chat_id, id);

-- Ferramentas que o Claude pediu. As que alteram algo esperam o toque do dono.
CREATE TABLE ai_calls (
  id TEXT PRIMARY KEY,
  chat_id TEXT NOT NULL REFERENCES ai_chats(id) ON DELETE CASCADE,
  message_id INTEGER NOT NULL,
  tool_use_id TEXT NOT NULL,
  name TEXT NOT NULL,
  input_json TEXT NOT NULL,
  writes INTEGER NOT NULL,
  preview_json TEXT,
  state TEXT NOT NULL,               -- novo | fazendo | feito | recusado | erro
  result_json TEXT,
  started_at INTEGER,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_ai_calls_chat ON ai_calls(chat_id, message_id);

-- Gasto de cada chamada, em milionésimos de dólar. Só números: entra no backup.
CREATE TABLE ai_usage (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at INTEGER NOT NULL,
  month TEXT NOT NULL,               -- AAAA-MM (Brasília)
  kind TEXT NOT NULL,                -- conversa | manual | cfm
  model TEXT NOT NULL,
  input INTEGER NOT NULL DEFAULT 0,
  cache_write INTEGER NOT NULL DEFAULT 0,
  cache_read INTEGER NOT NULL DEFAULT 0,
  output INTEGER NOT NULL DEFAULT 0,
  cost INTEGER NOT NULL,
  settled INTEGER NOT NULL DEFAULT 0 -- 0 = ainda é a reserva do pior caso
);
CREATE INDEX idx_ai_usage_month ON ai_usage(month);

-- Manual de marca: o PDF fica no R2 e o resumo acompanha as conversas
ALTER TABLE clients ADD COLUMN manual_key TEXT;
ALTER TABLE clients ADD COLUMN manual_name TEXT;
ALTER TABLE clients ADD COLUMN manual_size INTEGER NOT NULL DEFAULT 0;
ALTER TABLE clients ADD COLUMN manual_pages INTEGER;
ALTER TABLE clients ADD COLUMN manual_summary TEXT NOT NULL DEFAULT '';
