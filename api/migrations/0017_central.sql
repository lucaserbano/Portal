-- Central do cliente: projeto com etapas, contratos, formulários enviados, reuniões (só adições)

ALTER TABLE clients ADD COLUMN contact_email TEXT NOT NULL DEFAULT '';
ALTER TABLE clients ADD COLUMN contact_phone TEXT NOT NULL DEFAULT '';
-- Seções ligadas na central: JSON ["projeto","tarefas",...]. NULL = todas
ALTER TABLE clients ADD COLUMN hub_sections TEXT;
-- Código que abre o contrato: fica só o HMAC
ALTER TABLE clients ADD COLUMN access_code_hash TEXT;
-- Quem já tem link continua vendo só o que via (as tarefas), até o dono ligar o resto
UPDATE clients SET hub_sections = '["tarefas"]' WHERE share_token IS NOT NULL;

-- Datas do projeto são dias (AAAA-MM-DD, Brasília)
CREATE TABLE projects (
  id TEXT PRIMARY KEY,
  client_id TEXT NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  start_on TEXT,
  end_on TEXT,
  archived INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX idx_projects_client ON projects(client_id, archived, created_at);

CREATE TABLE project_stages (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  position REAL NOT NULL,
  start_on TEXT,
  end_on TEXT,
  done_on TEXT,
  note TEXT NOT NULL DEFAULT ''       -- o cliente vê
);
CREATE INDEX idx_stages_project ON project_stages(project_id, position);

CREATE TABLE contracts (
  id TEXT PRIMARY KEY,
  client_id TEXT NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  project_id TEXT REFERENCES projects(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'rascunho', -- rascunho | enviado | assinado | encerrado
  signed_on TEXT,
  r2_key TEXT,
  size INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX idx_contracts_client ON contracts(client_id, created_at);

-- Tentativas de abrir o contrato com o código (por link e por IP)
CREATE TABLE unlock_attempts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  client_id TEXT NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  ip_hash TEXT NOT NULL,
  at INTEGER NOT NULL
);
CREATE INDEX idx_unlock ON unlock_attempts(client_id, at);

-- Formulário que o cliente precisa preencher
CREATE TABLE form_assignments (
  id TEXT PRIMARY KEY,
  form_id TEXT NOT NULL REFERENCES forms(id) ON DELETE CASCADE,
  client_id TEXT NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  sent_at INTEGER NOT NULL,
  response_id TEXT,
  answered_at INTEGER
);
CREATE INDEX idx_assignments_client ON form_assignments(client_id, sent_at);
ALTER TABLE form_responses ADD COLUMN client_id TEXT;

CREATE TABLE bookings (
  id TEXT PRIMARY KEY,
  client_id TEXT REFERENCES clients(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  phone TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  start_at INTEGER NOT NULL,
  end_at INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'marcada',  -- marcada | cancelada
  event_href TEXT,
  event_uid TEXT,
  token TEXT NOT NULL UNIQUE,               -- link de remarcar e cancelar
  origin TEXT NOT NULL DEFAULT 'site',      -- central | site | whatsapp
  seq INTEGER NOT NULL DEFAULT 0,           -- versão do convite (.ics)
  ip_hash TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX idx_bookings_start ON bookings(status, start_at);
CREATE INDEX idx_bookings_client ON bookings(client_id, start_at);
