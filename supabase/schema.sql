-- ============================================================================
-- Financial ERP System (Mozambique PGC-NIRF — MZN)
-- Complete PostgreSQL Schema for Supabase SQL Editor
-- ============================================================================
-- Run this script once in: Supabase Dashboard -> SQL Editor -> New Query
-- Or push automatically from your terminal using: npm run db:push
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.users (
  id SERIAL PRIMARY KEY,
  uid TEXT NOT NULL UNIQUE,
  email TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'TREASURY_CONTROLLER',
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.chart_of_accounts (
  id SERIAL PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  company_code TEXT NOT NULL DEFAULT 'ALL',
  name TEXT NOT NULL,
  account_type TEXT NOT NULL,
  normal_balance TEXT NOT NULL,
  cash_flow_category TEXT NOT NULL DEFAULT 'OPERATING',
  parent_code TEXT,
  currency TEXT NOT NULL DEFAULT 'MZN',
  is_reconcilable BOOLEAN NOT NULL DEFAULT FALSE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.cost_centers (
  id SERIAL PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  company_code TEXT NOT NULL DEFAULT 'PRIMEWAY',
  name TEXT NOT NULL,
  department TEXT NOT NULL,
  budget_limit NUMERIC(19, 4) NOT NULL,
  currency TEXT NOT NULL DEFAULT 'MZN',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.bank_accounts (
  id SERIAL PRIMARY KEY,
  company_code TEXT NOT NULL DEFAULT 'PRIMEWAY',
  account_number TEXT NOT NULL UNIQUE,
  bank_name TEXT NOT NULL,
  iban TEXT NOT NULL,
  currency TEXT NOT NULL DEFAULT 'MZN',
  gl_account_code TEXT NOT NULL REFERENCES public.chart_of_accounts(code),
  current_balance NUMERIC(19, 4) NOT NULL DEFAULT 0.0000,
  last_reconciled_at TIMESTAMP,
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.accounting_periods (
  id SERIAL PRIMARY KEY,
  period_code TEXT NOT NULL UNIQUE,
  start_date TEXT NOT NULL,
  end_date TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'OPEN',
  closed_by TEXT,
  closed_at TIMESTAMP,
  closing_checksum TEXT
);

CREATE TABLE IF NOT EXISTS public.idempotency_keys (
  key TEXT PRIMARY KEY,
  endpoint TEXT NOT NULL,
  request_hash TEXT NOT NULL,
  response_status INTEGER NOT NULL,
  response_payload TEXT NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.journal_entries (
  id SERIAL PRIMARY KEY,
  company_code TEXT NOT NULL DEFAULT 'PRIMEWAY',
  entry_number TEXT NOT NULL UNIQUE,
  posting_date TEXT NOT NULL,
  period_code TEXT NOT NULL REFERENCES public.accounting_periods(period_code),
  description TEXT NOT NULL,
  reference_doc TEXT NOT NULL,
  source_module TEXT NOT NULL DEFAULT 'MANUAL_GL',
  status TEXT NOT NULL DEFAULT 'POSTED',
  base_currency TEXT NOT NULL DEFAULT 'MZN',
  transaction_currency TEXT NOT NULL DEFAULT 'MZN',
  exchange_rate NUMERIC(18, 8) NOT NULL DEFAULT 1.00000000,
  total_debit NUMERIC(19, 4) NOT NULL,
  total_credit NUMERIC(19, 4) NOT NULL,
  reversed_from_id INTEGER,
  reversal_entry_id INTEGER,
  idempotency_key TEXT UNIQUE,
  created_by TEXT NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_journal_entries_balanced CHECK (total_debit = total_credit)
);

CREATE TABLE IF NOT EXISTS public.journal_entry_lines (
  id SERIAL PRIMARY KEY,
  journal_entry_id INTEGER NOT NULL REFERENCES public.journal_entries(id),
  line_number INTEGER NOT NULL,
  account_code TEXT NOT NULL REFERENCES public.chart_of_accounts(code),
  cost_center_code TEXT REFERENCES public.cost_centers(code),
  description TEXT NOT NULL,
  debit_tx NUMERIC(19, 4) NOT NULL DEFAULT 0.0000,
  credit_tx NUMERIC(19, 4) NOT NULL DEFAULT 0.0000,
  debit_base NUMERIC(19, 4) NOT NULL DEFAULT 0.0000,
  credit_base NUMERIC(19, 4) NOT NULL DEFAULT 0.0000,
  reconciled BOOLEAN NOT NULL DEFAULT FALSE,
  bank_statement_line_id INTEGER,
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.accounts_payable (
  id SERIAL PRIMARY KEY,
  company_code TEXT NOT NULL DEFAULT 'PRIMEWAY',
  invoice_number TEXT NOT NULL UNIQUE,
  vendor_name TEXT NOT NULL,
  cost_center_code TEXT NOT NULL REFERENCES public.cost_centers(code),
  expense_account_code TEXT NOT NULL REFERENCES public.chart_of_accounts(code),
  issue_date TEXT NOT NULL,
  due_date TEXT NOT NULL,
  early_discount_date TEXT,
  early_discount_rate NUMERIC(7, 4) NOT NULL DEFAULT 0.0000,
  overdue_penalty_rate NUMERIC(7, 4) NOT NULL DEFAULT 0.0000,
  daily_interest_rate NUMERIC(9, 6) NOT NULL DEFAULT 0.000333,
  currency TEXT NOT NULL DEFAULT 'MZN',
  exchange_rate NUMERIC(18, 8) NOT NULL DEFAULT 1.00000000,
  original_amount NUMERIC(19, 4) NOT NULL,
  paid_amount NUMERIC(19, 4) NOT NULL DEFAULT 0.0000,
  discount_taken NUMERIC(19, 4) NOT NULL DEFAULT 0.0000,
  penalty_applied NUMERIC(19, 4) NOT NULL DEFAULT 0.0000,
  status TEXT NOT NULL DEFAULT 'OPEN',
  accrual_journal_entry_id INTEGER,
  last_settlement_entry_id INTEGER,
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.accounts_receivable (
  id SERIAL PRIMARY KEY,
  company_code TEXT NOT NULL DEFAULT 'PRIMEWAY',
  invoice_number TEXT NOT NULL UNIQUE,
  customer_name TEXT NOT NULL,
  cost_center_code TEXT NOT NULL REFERENCES public.cost_centers(code),
  revenue_account_code TEXT NOT NULL REFERENCES public.chart_of_accounts(code),
  issue_date TEXT NOT NULL,
  due_date TEXT NOT NULL,
  early_discount_date TEXT,
  early_discount_rate NUMERIC(7, 4) NOT NULL DEFAULT 0.0000,
  overdue_penalty_rate NUMERIC(7, 4) NOT NULL DEFAULT 0.0000,
  daily_interest_rate NUMERIC(9, 6) NOT NULL DEFAULT 0.000333,
  currency TEXT NOT NULL DEFAULT 'MZN',
  exchange_rate NUMERIC(18, 8) NOT NULL DEFAULT 1.00000000,
  original_amount NUMERIC(19, 4) NOT NULL,
  received_amount NUMERIC(19, 4) NOT NULL DEFAULT 0.0000,
  discount_given NUMERIC(19, 4) NOT NULL DEFAULT 0.0000,
  penalty_charged NUMERIC(19, 4) NOT NULL DEFAULT 0.0000,
  status TEXT NOT NULL DEFAULT 'OPEN',
  accrual_journal_entry_id INTEGER,
  last_settlement_entry_id INTEGER,
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.bank_statement_lines (
  id SERIAL PRIMARY KEY,
  company_code TEXT NOT NULL DEFAULT 'PRIMEWAY',
  bank_account_id INTEGER NOT NULL REFERENCES public.bank_accounts(id),
  external_fit_id TEXT NOT NULL UNIQUE,
  transaction_date TEXT NOT NULL,
  description TEXT NOT NULL,
  reference_code TEXT,
  amount NUMERIC(19, 4) NOT NULL,
  currency TEXT NOT NULL DEFAULT 'MZN',
  status TEXT NOT NULL DEFAULT 'UNMATCHED',
  matched_journal_line_id INTEGER,
  match_confidence INTEGER DEFAULT 0,
  match_reason TEXT,
  imported_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.audit_logs (
  id SERIAL PRIMARY KEY,
  company_code TEXT NOT NULL DEFAULT 'PRIMEWAY',
  entity_table TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  action TEXT NOT NULL,
  actor_uid TEXT NOT NULL,
  actor_email TEXT NOT NULL,
  idempotency_key TEXT,
  previous_state TEXT,
  new_state TEXT NOT NULL,
  checksum TEXT NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

-- Performance indexes for multi-company queries
CREATE INDEX IF NOT EXISTS idx_journal_entries_company ON public.journal_entries (company_code, posting_date DESC);
CREATE INDEX IF NOT EXISTS idx_journal_entry_lines_entry ON public.journal_entry_lines (journal_entry_id);
CREATE INDEX IF NOT EXISTS idx_journal_entry_lines_account ON public.journal_entry_lines (account_code);
CREATE INDEX IF NOT EXISTS idx_ap_company ON public.accounts_payable (company_code, status);
CREATE INDEX IF NOT EXISTS idx_ar_company ON public.accounts_receivable (company_code, status);
CREATE INDEX IF NOT EXISTS idx_bank_lines_company ON public.bank_statement_lines (company_code, status);
CREATE INDEX IF NOT EXISTS idx_audit_logs_company ON public.audit_logs (company_code, created_at DESC);
