-- Dia de trabalho e agentes (só adições)

CREATE TABLE workdays (
  day TEXT PRIMARY KEY,          -- AAAA-MM-DD (Brasília)
  started_at INTEGER NOT NULL,
  started_by TEXT NOT NULL,      -- horario | botao
  ended_at INTEGER,
  summary_json TEXT
);

-- Cada vez que um agente é chamado
CREATE TABLE agent_runs (
  id TEXT PRIMARY KEY,           -- também é o código que o agente apresenta
  day TEXT NOT NULL,
  agent TEXT NOT NULL,           -- carteiro | secretario | arquivista | financeiro | conteudista
  slot TEXT NOT NULL,            -- manha | tarde | x:<hora> (rodado de novo à mão)
  asked_by TEXT NOT NULL,        -- horario | botao
  status TEXT NOT NULL,          -- pedido | rodando | concluido | erro
  summary TEXT NOT NULL DEFAULT '',
  error TEXT,
  session_url TEXT,
  asked_at INTEGER NOT NULL,
  started_at INTEGER,
  finished_at INTEGER,
  UNIQUE (day, agent, slot)
);

-- Cartões que os agentes entregam
CREATE TABLE agent_items (
  id TEXT PRIMARY KEY,
  run_id TEXT NOT NULL,
  agent TEXT NOT NULL,
  day TEXT NOT NULL,
  kind TEXT NOT NULL,            -- feito | acao
  key TEXT NOT NULL DEFAULT '',  -- assunto do cartão: o mesmo assunto não vira dois cartões
  title TEXT NOT NULL,
  text TEXT NOT NULL DEFAULT '',
  action_json TEXT,              -- ação sugerida, já conferida
  client_id TEXT REFERENCES clients(id) ON DELETE SET NULL,
  task_id TEXT REFERENCES tasks(id) ON DELETE SET NULL,
  state TEXT NOT NULL DEFAULT 'novo',  -- novo | fazendo | feito | adiado | descartado
  until_day TEXT,                -- adiado até
  result TEXT,                   -- o que aconteceu ao fazer
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  decided_at INTEGER
);
CREATE INDEX idx_agent_items_day ON agent_items(state, day);
CREATE INDEX idx_agent_items_key ON agent_items(agent, key);

-- E-mails da caixa da Ars que o carteiro já viu. Sem o texto da mensagem.
CREATE TABLE mail_seen (
  id TEXT PRIMARY KEY,
  run_id TEXT NOT NULL DEFAULT '',  -- execução que recebeu a mensagem por último
  message_id TEXT NOT NULL DEFAULT '',
  from_name TEXT NOT NULL DEFAULT '',
  from_addr TEXT NOT NULL DEFAULT '',
  reply_to TEXT NOT NULL DEFAULT '',
  subject TEXT NOT NULL DEFAULT '',
  sent_at INTEGER,
  spam INTEGER NOT NULL DEFAULT 0,
  replied_at INTEGER,
  seen_at INTEGER NOT NULL
);

-- De onde veio o tema: '' = o dono; conteudista = sugestão aceita
ALTER TABLE themes ADD COLUMN source TEXT NOT NULL DEFAULT '';
