-- Financeiro por cliente: valor mensal, dia do vencimento e pagamentos por mês (só adições)
ALTER TABLE clients ADD COLUMN fee_cents INTEGER;   -- valor mensal em centavos (NULL = sem contrato)
ALTER TABLE clients ADD COLUMN due_day INTEGER;     -- dia do vencimento (1–31; meses curtos usam o último dia)

CREATE TABLE payments (
  client_id TEXT NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  month TEXT NOT NULL,                 -- AAAA-MM
  amount_cents INTEGER NOT NULL,
  paid_at INTEGER NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (client_id, month)
);
