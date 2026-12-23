-- Orçamentos, contrato gerado e valores a receber (só adições)

-- Dados do contrato: quem assina pelo cliente
ALTER TABLE clients ADD COLUMN legal_name TEXT NOT NULL DEFAULT '';
ALTER TABLE clients ADD COLUMN tax_id TEXT NOT NULL DEFAULT '';     -- CPF ou CNPJ
ALTER TABLE clients ADD COLUMN address TEXT NOT NULL DEFAULT '';

CREATE TABLE proposals (
  id TEXT PRIMARY KEY,
  client_id TEXT REFERENCES clients(id) ON DELETE SET NULL,  -- NULL = contato que ainda não é cliente
  contact_name TEXT NOT NULL DEFAULT '',
  contact_email TEXT NOT NULL DEFAULT '',
  contact_phone TEXT NOT NULL DEFAULT '',
  title TEXT NOT NULL,
  intro TEXT NOT NULL DEFAULT '',
  items_json TEXT NOT NULL DEFAULT '[]',     -- [{title, detail, cents}]
  discount_cents INTEGER NOT NULL DEFAULT 0,
  deadline_days INTEGER,                     -- prazo em dias corridos a partir da assinatura
  valid_until TEXT,                          -- AAAA-MM-DD (Brasília)
  notes TEXT NOT NULL DEFAULT '',            -- só o dono vê
  status TEXT NOT NULL DEFAULT 'rascunho',   -- rascunho | enviado | aceito | recusado
  token TEXT NOT NULL UNIQUE,                -- link /p/<token>
  sent_on TEXT,                              -- dia em que o link foi aberto ao cliente
  version INTEGER NOT NULL DEFAULT 1,        -- muda a cada edição: o aceite diz qual versão a pessoa leu
  accepted_at INTEGER,
  accepted_name TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX idx_proposals_client ON proposals(client_id, created_at);

ALTER TABLE contracts ADD COLUMN proposal_id TEXT;    -- contrato gerado de um orçamento
ALTER TABLE contracts ADD COLUMN body TEXT;           -- texto com campos {{…}}
ALTER TABLE contracts ADD COLUMN fields_json TEXT;    -- dados congelados quando sai do rascunho
ALTER TABLE contracts ADD COLUMN started_at INTEGER;  -- entrada automática já feita
CREATE UNIQUE INDEX idx_contracts_proposal ON contracts(proposal_id) WHERE proposal_id IS NOT NULL;

-- Valores a receber: parcelas de contrato, avulsos e as mensalidades já pagas.
-- (a mensalidade em aberto é calculada de clients.fee_cents e due_day)
CREATE TABLE receivables (
  id TEXT PRIMARY KEY,
  client_id TEXT NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  contract_id TEXT REFERENCES contracts(id) ON DELETE SET NULL,
  project_id TEXT REFERENCES projects(id) ON DELETE SET NULL,
  kind TEXT NOT NULL DEFAULT 'avulso',       -- assinatura | entrega | mensal | avulso
  month TEXT,                                -- AAAA-MM, só no mensal
  description TEXT NOT NULL DEFAULT '',
  due_on TEXT,                               -- AAAA-MM-DD; NULL na parcela de entrega (vale a data do projeto)
  amount_cents INTEGER NOT NULL,
  received_on TEXT,
  received_cents INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX idx_receivables_client ON receivables(client_id, due_on);
CREATE INDEX idx_receivables_due ON receivables(due_on);
CREATE UNIQUE INDEX idx_receivables_month ON receivables(client_id, month) WHERE month IS NOT NULL;

-- Pagamentos mensais já marcados. A tabela payments fica como estava, sem uso.
INSERT INTO receivables (id, client_id, kind, month, description, due_on, amount_cents, received_on, received_cents, created_at, updated_at)
SELECT 'rc_' || lower(hex(randomblob(8))), p.client_id, 'mensal', p.month, 'Mensalidade',
  MIN(date(p.month || '-01', '+1 month', '-1 day'), p.month || '-' || printf('%02d', COALESCE(c.due_day, 31))),
  p.amount_cents, date(p.paid_at - 10800, 'unixepoch'), p.amount_cents, p.paid_at, p.paid_at
FROM payments p JOIN clients c ON c.id = p.client_id;
