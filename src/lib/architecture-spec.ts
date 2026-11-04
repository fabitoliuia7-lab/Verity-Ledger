export const POSTGRESQL_DDL_SPECIFICATION = `-- ============================================================================
-- VERITY LEDGER: ENTERPRISE FINANCIAL ERP ENGINE — POSTGRESQL 16+ DDL
-- Strict NUMERIC(19,4) Monetary Precision & NUMERIC(18,8) FX Snapshots
-- ============================================================================

-- 1. CHART OF ACCOUNTS & COST CENTERS
CREATE TABLE chart_of_accounts (
    id SERIAL PRIMARY KEY,
    code TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    account_type TEXT NOT NULL CHECK (account_type IN ('ASSET', 'LIABILITY', 'EQUITY', 'REVENUE', 'EXPENSE')),
    normal_balance TEXT NOT NULL CHECK (normal_balance IN ('DEBIT', 'CREDIT')),
    cash_flow_category TEXT NOT NULL DEFAULT 'OPERATING'
        CHECK (cash_flow_category IN ('OPERATING', 'INVESTING', 'FINANCING', 'CASH')),
    parent_code TEXT REFERENCES chart_of_accounts(code),
    currency CHAR(3) NOT NULL DEFAULT 'USD',
    is_reconcilable BOOLEAN NOT NULL DEFAULT FALSE,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE cost_centers (
    id SERIAL PRIMARY KEY,
    code TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    department TEXT NOT NULL,
    budget_limit NUMERIC(19, 4) NOT NULL CHECK (budget_limit >= 0),
    currency CHAR(3) NOT NULL DEFAULT 'USD',
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. ACCOUNTING PERIODS & IDEMPOTENCY LAYER
CREATE TABLE accounting_periods (
    id SERIAL PRIMARY KEY,
    period_code CHAR(7) NOT NULL UNIQUE, -- Format: YYYY-MM
    start_date DATE NOT NULL,
    end_date DATE NOT NULL,
    status TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'CLOSED', 'LOCKED')),
    closed_by TEXT,
    closed_at TIMESTAMPTZ,
    closing_checksum CHAR(64)
);

CREATE TABLE idempotency_keys (
    key TEXT PRIMARY KEY,
    endpoint TEXT NOT NULL,
    request_hash CHAR(64) NOT NULL,
    response_status INTEGER NOT NULL,
    response_payload JSONB NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. IMMUTABLE DOUBLE-ENTRY GENERAL LEDGER
CREATE TABLE journal_entries (
    id SERIAL PRIMARY KEY,
    entry_number TEXT NOT NULL UNIQUE,
    posting_date DATE NOT NULL,
    period_code CHAR(7) NOT NULL REFERENCES accounting_periods(period_code),
    description TEXT NOT NULL,
    reference_doc TEXT NOT NULL,
    source_module TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'POSTED' CHECK (status IN ('POSTED', 'REVERSED')),
    base_currency CHAR(3) NOT NULL DEFAULT 'USD',
    transaction_currency CHAR(3) NOT NULL DEFAULT 'USD',
    exchange_rate NUMERIC(18, 8) NOT NULL DEFAULT 1.00000000 CHECK (exchange_rate > 0),
    total_debit NUMERIC(19, 4) NOT NULL CHECK (total_debit > 0),
    total_credit NUMERIC(19, 4) NOT NULL CHECK (total_credit > 0),
    reversed_from_id INTEGER REFERENCES journal_entries(id),
    reversal_entry_id INTEGER REFERENCES journal_entries(id),
    idempotency_key TEXT UNIQUE,
    created_by TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_header_balanced CHECK (total_debit = total_credit)
);

CREATE TABLE journal_entry_lines (
    id SERIAL PRIMARY KEY,
    journal_entry_id INTEGER NOT NULL REFERENCES journal_entries(id) ON DELETE RESTRICT,
    line_number INTEGER NOT NULL,
    account_code TEXT NOT NULL REFERENCES chart_of_accounts(code),
    cost_center_code TEXT REFERENCES cost_centers(code),
    description TEXT NOT NULL,
    debit_tx NUMERIC(19, 4) NOT NULL DEFAULT 0.0000 CHECK (debit_tx >= 0),
    credit_tx NUMERIC(19, 4) NOT NULL DEFAULT 0.0000 CHECK (credit_tx >= 0),
    debit_base NUMERIC(19, 4) NOT NULL DEFAULT 0.0000 CHECK (debit_base >= 0),
    credit_base NUMERIC(19, 4) NOT NULL DEFAULT 0.0000 CHECK (credit_base >= 0),
    reconciled BOOLEAN NOT NULL DEFAULT FALSE,
    bank_statement_line_id INTEGER,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    -- Strictly positive Debit OR positive Credit per line, never both or zero
    CONSTRAINT chk_single_sided_line CHECK (
        (debit_tx > 0 AND credit_tx = 0 AND debit_base > 0 AND credit_base = 0) OR
        (credit_tx > 0 AND debit_tx = 0 AND credit_base > 0 AND debit_base = 0)
    ),
    UNIQUE (journal_entry_id, line_number)
);

-- 4. DEFERRABLE ACID CONSTRAINT TRIGGER: SUM(debit) == SUM(credit)
CREATE OR REPLACE FUNCTION enforce_journal_entry_balance()
RETURNS TRIGGER AS $$
DECLARE
    v_entry_id INTEGER := COALESCE(NEW.journal_entry_id, OLD.journal_entry_id);
    v_sum_debit_tx NUMERIC(19, 4);
    v_sum_credit_tx NUMERIC(19, 4);
    v_sum_debit_base NUMERIC(19, 4);
    v_sum_credit_base NUMERIC(19, 4);
    v_header_debit NUMERIC(19, 4);
    v_line_count INTEGER;
BEGIN
    SELECT COUNT(*), COALESCE(SUM(debit_tx), 0), COALESCE(SUM(credit_tx), 0),
           COALESCE(SUM(debit_base), 0), COALESCE(SUM(credit_base), 0)
      INTO v_line_count, v_sum_debit_tx, v_sum_credit_tx, v_sum_debit_base, v_sum_credit_base
      FROM journal_entry_lines
     WHERE journal_entry_id = v_entry_id;

    IF v_line_count < 2 THEN
        RAISE EXCEPTION 'ACID Violation: Journal Entry % must contain at least 2 lines.', v_entry_id;
    END IF;

    IF v_sum_debit_tx <> v_sum_credit_tx OR v_sum_debit_base <> v_sum_credit_base THEN
        RAISE EXCEPTION 'ACID Violation on JE %: SUM(debit)=% != SUM(credit)=%',
            v_entry_id, v_sum_debit_base, v_sum_credit_base;
    END IF;

    SELECT total_debit INTO v_header_debit FROM journal_entries WHERE id = v_entry_id;
    IF v_sum_debit_base <> v_header_debit THEN
        RAISE EXCEPTION 'Header mismatch on JE %: Header=% vs Lines=%',
            v_entry_id, v_header_debit, v_sum_debit_base;
    END IF;

    RETURN NULL;
END;
$$ LANGUAGE plpgsql;

CREATE CONSTRAINT TRIGGER trg_enforce_double_entry_balance
AFTER INSERT OR UPDATE OR DELETE ON journal_entry_lines
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION enforce_journal_entry_balance();

-- 5. IMMUTABILITY & PERIOD CLOSING GUARDS
CREATE OR REPLACE FUNCTION prevent_ledger_mutation()
RETURNS TRIGGER AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN
        RAISE EXCEPTION 'Compliance Violation: DELETE on ledger tables is strictly prohibited. Post a counter-entry.';
    END IF;
    IF TG_TABLE_NAME = 'journal_entries' AND OLD.status = 'REVERSED' THEN
        RAISE EXCEPTION 'Compliance Violation: Reversed journal entries are permanently sealed.';
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_immutable_journal_entries
BEFORE DELETE OR UPDATE ON journal_entries
FOR EACH ROW EXECUTE FUNCTION prevent_ledger_mutation();
`;

export const CONCURRENCY_AND_LOCKING_PATTERNS = `// ============================================================================
// PESSIMISTIC LOCKING (SELECT ... FOR UPDATE) & IDEMPOTENT TRANSACTION PATTERN
// ============================================================================

export async function settleInvoiceTransactionally(
  pool: Pool,
  idempotencyKey: string,
  payload: SettlementRequestDto
) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN ISOLATION LEVEL READ COMMITTED');

    // 1. Idempotency Guard: Acquire advisory or row lock on idempotency token
    const existingKey = await client.query(
      'SELECT response_status, response_payload FROM idempotency_keys WHERE key = $1 FOR UPDATE',
      [idempotencyKey]
    );
    if (existingKey.rowCount && existingKey.rowCount > 0) {
      await client.query('COMMIT');
      return JSON.parse(existingKey.rows[0].response_payload);
    }

    // 2. Period Lock Guard: Verify target accounting period is OPEN
    const periodRes = await client.query(
      'SELECT status FROM accounting_periods WHERE period_code = $1 FOR SHARE',
      [payload.periodCode]
    );
    if (periodRes.rows[0]?.status !== 'OPEN') {
      throw new Error(\`Accounting period \${payload.periodCode} is CLOSED/LOCKED.\`);
    }

    // 3. Pessimistic Row Lock on Invoice & Bank Account (Deterministic Lock Ordering)
    const invRes = await client.query(
      'SELECT * FROM accounts_payable WHERE id = $1 FOR UPDATE NOWAIT',
      [payload.invoiceId]
    );
    const bankRes = await client.query(
      'SELECT * FROM bank_accounts WHERE gl_account_code = $1 FOR UPDATE',
      [payload.bankGlAccountCode]
    );

    // 4. Compute fixed-point NUMERIC(19,4) settlement, discount, and late penalties
    // 5. Insert immutable journal_entries + journal_entry_lines + audit_logs
    // 6. Persist idempotency response and COMMIT atomically
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}`;

export const SAMPLE_API_PAYLOADS = {
  postJournalEntry: {
    endpoint: 'POST /api/journal-entries',
    headers: {
      'Content-Type': 'application/json',
      'Idempotency-Key': 'idem-je-2026-11-03-8841a',
    },
    request: {
      postingDate: '2026-11-03',
      periodCode: '2026-11',
      description: 'Multi-Currency EU Cloud Hosting Settlement (EUR -> USD)',
      referenceDoc: 'INV-EU-99412',
      transactionCurrency: 'EUR',
      exchangeRate: '1.08450000',
      lines: [
        {
          accountCode: '5100',
          costCenterCode: 'CC-100',
          description: 'Frankfurt Bare-Metal Cluster Allocation',
          debitTx: '15000.0000',
          creditTx: '0.0000',
        },
        {
          accountCode: '1010',
          costCenterCode: 'CC-100',
          description: 'Treasury Wire Outflow (EUR Spot 1.0845)',
          debitTx: '0.0000',
          creditTx: '15000.0000',
        },
      ],
    },
    response: {
      status: 201,
      idempotentReplay: false,
      entry: {
        id: 108,
        entryNumber: 'JE-2026-0008',
        status: 'POSTED',
        baseCurrency: 'USD',
        transactionCurrency: 'EUR',
        exchangeRate: '1.08450000',
        totalDebit: '16267.5000',
        totalCredit: '16267.5000',
      },
    },
  },
  settleInvoice: {
    endpoint: 'POST /api/invoices/settle',
    headers: {
      'Content-Type': 'application/json',
      'Idempotency-Key': 'idem-settle-ap-2026-0042',
    },
    request: {
      kind: 'AP',
      invoiceId: 1,
      paymentDate: '2026-11-03',
      settlementPrincipalAmount: '18500.0000',
      bankGlAccountCode: '1010',
    },
    response: {
      status: 200,
      calculation: {
        principalSettled: '18500.0000',
        discountAmount: '370.0000',
        penaltyAmount: '0.0000',
        interestAmount: '0.0000',
        netCashAmount: '18130.0000',
        newStatus: 'PAID',
      },
      journalEntryNumber: 'JE-2026-0009',
    },
  },
};
