import { relations } from 'drizzle-orm';
import {
  boolean,
  integer,
  numeric,
  pgTable,
  serial,
  text,
  timestamp,
} from 'drizzle-orm/pg-core';

// 1. Application Users (linked to Firebase Auth UID)
export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull(),
  role: text('role').notNull().default('TREASURY_CONTROLLER'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 2. Chart of Accounts (Hierarchical Double-Entry Account Structure)
export const chartOfAccounts = pgTable('chart_of_accounts', {
  id: serial('id').primaryKey(),
  code: text('code').notNull().unique(), // e.g. '1010', '1200', '2010', '4010', '5100'
  companyCode: text('company_code').notNull().default('ALL'), // ALL | PRIMEWAY | EDUNOVA
  name: text('name').notNull(),
  accountType: text('account_type').notNull(), // ASSET | LIABILITY | EQUITY | REVENUE | EXPENSE
  normalBalance: text('normal_balance').notNull(), // DEBIT | CREDIT
  cashFlowCategory: text('cash_flow_category').notNull().default('OPERATING'), // OPERATING | INVESTING | FINANCING | CASH
  parentCode: text('parent_code'),
  currency: text('currency').notNull().default('MZN'),
  isReconcilable: boolean('is_reconcilable').notNull().default(false),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 3. Cost Centers (Departmental Budget & Analytical Allocation)
export const costCenters = pgTable('cost_centers', {
  id: serial('id').primaryKey(),
  code: text('code').notNull().unique(), // e.g. 'CC-PW-100', 'CC-ED-100'
  companyCode: text('company_code').notNull().default('PRIMEWAY'), // PRIMEWAY | EDUNOVA
  name: text('name').notNull(),
  department: text('department').notNull(),
  budgetLimit: numeric('budget_limit', { precision: 19, scale: 4 }).notNull(),
  currency: text('currency').notNull().default('MZN'),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 4. Corporate Bank Accounts (Multi-Currency Treasury Accounts)
export const bankAccounts = pgTable('bank_accounts', {
  id: serial('id').primaryKey(),
  companyCode: text('company_code').notNull().default('PRIMEWAY'), // PRIMEWAY | EDUNOVA
  accountNumber: text('account_number').notNull().unique(),
  bankName: text('bank_name').notNull(),
  iban: text('iban').notNull(),
  currency: text('currency').notNull().default('MZN'),
  glAccountCode: text('gl_account_code')
    .notNull()
    .references(() => chartOfAccounts.code),
  currentBalance: numeric('current_balance', { precision: 19, scale: 4 })
    .notNull()
    .default('0.0000'),
  lastReconciledAt: timestamp('last_reconciled_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 5. Accounting Periods (Period Closing & Retroactive Lock Control)
export const accountingPeriods = pgTable('accounting_periods', {
  id: serial('id').primaryKey(),
  periodCode: text('period_code').notNull().unique(), // e.g. '2026-10', '2026-11'
  startDate: text('start_date').notNull(), // YYYY-MM-DD
  endDate: text('end_date').notNull(), // YYYY-MM-DD
  status: text('status').notNull().default('OPEN'), // OPEN | CLOSED | LOCKED
  closedBy: text('closed_by'),
  closedAt: timestamp('closed_at'),
  closingChecksum: text('closing_checksum'),
});

// 6. Idempotency Keys (Preventing Duplicate Ledger Postings & Settlements)
export const idempotencyKeys = pgTable('idempotency_keys', {
  key: text('key').primaryKey(),
  endpoint: text('endpoint').notNull(),
  requestHash: text('request_hash').notNull(),
  responseStatus: integer('response_status').notNull(),
  responsePayload: text('response_payload').notNull(), // JSON serialized
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 7. Journal Entries (Immutable Header Record with FX Snapshot)
export const journalEntries = pgTable('journal_entries', {
  id: serial('id').primaryKey(),
  companyCode: text('company_code').notNull().default('PRIMEWAY'), // PRIMEWAY | EDUNOVA
  entryNumber: text('entry_number').notNull().unique(), // e.g. 'JE-PW-0001'
  postingDate: text('posting_date').notNull(), // YYYY-MM-DD
  periodCode: text('period_code')
    .notNull()
    .references(() => accountingPeriods.periodCode),
  description: text('description').notNull(),
  referenceDoc: text('reference_doc').notNull(),
  sourceModule: text('source_module').notNull().default('MANUAL_GL'), // MANUAL_GL | AP_SETTLEMENT | AR_SETTLEMENT | BANK_RECON | REVERSAL | INVOICE_ACCRUAL
  status: text('status').notNull().default('POSTED'), // POSTED | REVERSED
  baseCurrency: text('base_currency').notNull().default('MZN'),
  transactionCurrency: text('transaction_currency').notNull().default('MZN'),
  exchangeRate: numeric('exchange_rate', { precision: 18, scale: 8 })
    .notNull()
    .default('1.00000000'),
  totalDebit: numeric('total_debit', { precision: 19, scale: 4 }).notNull(),
  totalCredit: numeric('total_credit', { precision: 19, scale: 4 }).notNull(),
  reversedFromId: integer('reversed_from_id'),
  reversalEntryId: integer('reversal_entry_id'),
  idempotencyKey: text('idempotency_key').unique(),
  createdBy: text('created_by').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 8. Journal Entry Lines (Immutable Double-Entry Lines in Tx & Base Currency)
export const journalEntryLines = pgTable('journal_entry_lines', {
  id: serial('id').primaryKey(),
  journalEntryId: integer('journal_entry_id')
    .notNull()
    .references(() => journalEntries.id),
  lineNumber: integer('line_number').notNull(),
  accountCode: text('account_code')
    .notNull()
    .references(() => chartOfAccounts.code),
  costCenterCode: text('cost_center_code').references(() => costCenters.code),
  description: text('description').notNull(),
  debitTx: numeric('debit_tx', { precision: 19, scale: 4 })
    .notNull()
    .default('0.0000'),
  creditTx: numeric('credit_tx', { precision: 19, scale: 4 })
    .notNull()
    .default('0.0000'),
  debitBase: numeric('debit_base', { precision: 19, scale: 4 })
    .notNull()
    .default('0.0000'),
  creditBase: numeric('credit_base', { precision: 19, scale: 4 })
    .notNull()
    .default('0.0000'),
  reconciled: boolean('reconciled').notNull().default(false),
  bankStatementLineId: integer('bank_statement_line_id'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 9. Accounts Payable (Vendor Invoices, Early Discounts & Overdue Penalties)
export const accountsPayable = pgTable('accounts_payable', {
  id: serial('id').primaryKey(),
  companyCode: text('company_code').notNull().default('PRIMEWAY'), // PRIMEWAY | EDUNOVA
  invoiceNumber: text('invoice_number').notNull().unique(),
  vendorName: text('vendor_name').notNull(),
  costCenterCode: text('cost_center_code')
    .notNull()
    .references(() => costCenters.code),
  expenseAccountCode: text('expense_account_code')
    .notNull()
    .references(() => chartOfAccounts.code),
  issueDate: text('issue_date').notNull(),
  dueDate: text('due_date').notNull(),
  earlyDiscountDate: text('early_discount_date'),
  earlyDiscountRate: numeric('early_discount_rate', { precision: 7, scale: 4 })
    .notNull()
    .default('0.0000'), // e.g., 0.0200 = 2%
  overduePenaltyRate: numeric('overdue_penalty_rate', { precision: 7, scale: 4 })
    .notNull()
    .default('0.0000'), // e.g., 0.0200 = 2% flat penalty
  dailyInterestRate: numeric('daily_interest_rate', { precision: 9, scale: 6 })
    .notNull()
    .default('0.000333'), // e.g., 0.0333% per day
  currency: text('currency').notNull().default('MZN'),
  exchangeRate: numeric('exchange_rate', { precision: 18, scale: 8 })
    .notNull()
    .default('1.00000000'),
  originalAmount: numeric('original_amount', { precision: 19, scale: 4 }).notNull(),
  paidAmount: numeric('paid_amount', { precision: 19, scale: 4 })
    .notNull()
    .default('0.0000'),
  discountTaken: numeric('discount_taken', { precision: 19, scale: 4 })
    .notNull()
    .default('0.0000'),
  penaltyApplied: numeric('penalty_applied', { precision: 19, scale: 4 })
    .notNull()
    .default('0.0000'),
  status: text('status').notNull().default('OPEN'), // OPEN | PARTIAL | PAID | CANCELLED
  accrualJournalEntryId: integer('accrual_journal_entry_id'),
  lastSettlementEntryId: integer('last_settlement_entry_id'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 10. Accounts Receivable (Customer Invoices, Early Discounts & Late Fees)
export const accountsReceivable = pgTable('accounts_receivable', {
  id: serial('id').primaryKey(),
  companyCode: text('company_code').notNull().default('PRIMEWAY'), // PRIMEWAY | EDUNOVA
  invoiceNumber: text('invoice_number').notNull().unique(),
  customerName: text('customer_name').notNull(),
  costCenterCode: text('cost_center_code')
    .notNull()
    .references(() => costCenters.code),
  revenueAccountCode: text('revenue_account_code')
    .notNull()
    .references(() => chartOfAccounts.code),
  issueDate: text('issue_date').notNull(),
  dueDate: text('due_date').notNull(),
  earlyDiscountDate: text('early_discount_date'),
  earlyDiscountRate: numeric('early_discount_rate', { precision: 7, scale: 4 })
    .notNull()
    .default('0.0000'),
  overduePenaltyRate: numeric('overdue_penalty_rate', { precision: 7, scale: 4 })
    .notNull()
    .default('0.0000'),
  dailyInterestRate: numeric('daily_interest_rate', { precision: 9, scale: 6 })
    .notNull()
    .default('0.000333'),
  currency: text('currency').notNull().default('MZN'),
  exchangeRate: numeric('exchange_rate', { precision: 18, scale: 8 })
    .notNull()
    .default('1.00000000'),
  originalAmount: numeric('original_amount', { precision: 19, scale: 4 }).notNull(),
  receivedAmount: numeric('received_amount', { precision: 19, scale: 4 })
    .notNull()
    .default('0.0000'),
  discountGiven: numeric('discount_given', { precision: 19, scale: 4 })
    .notNull()
    .default('0.0000'),
  penaltyCharged: numeric('penalty_charged', { precision: 19, scale: 4 })
    .notNull()
    .default('0.0000'),
  status: text('status').notNull().default('OPEN'), // OPEN | PARTIAL | PAID | CANCELLED
  accrualJournalEntryId: integer('accrual_journal_entry_id'),
  lastSettlementEntryId: integer('last_settlement_entry_id'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 11. Bank Statement Lines (OFX / CSV Ingestion & Tolerance Matching)
export const bankStatementLines = pgTable('bank_statement_lines', {
  id: serial('id').primaryKey(),
  companyCode: text('company_code').notNull().default('PRIMEWAY'), // PRIMEWAY | EDUNOVA
  bankAccountId: integer('bank_account_id')
    .notNull()
    .references(() => bankAccounts.id),
  externalFitId: text('external_fit_id').notNull().unique(),
  transactionDate: text('transaction_date').notNull(),
  description: text('description').notNull(),
  referenceCode: text('reference_code'),
  amount: numeric('amount', { precision: 19, scale: 4 }).notNull(), // Positive for inflow, negative for outflow
  currency: text('currency').notNull().default('MZN'),
  status: text('status').notNull().default('UNMATCHED'), // UNMATCHED | MATCHED | RECONCILED
  matchedJournalLineId: integer('matched_journal_line_id'),
  matchConfidence: integer('match_confidence').default(0),
  matchReason: text('match_reason'),
  importedAt: timestamp('imported_at').defaultNow().notNull(),
});

// 12. Immutable Audit Logs (Cryptographic Hash Chain & Compliance Trail)
export const auditLogs = pgTable('audit_logs', {
  id: serial('id').primaryKey(),
  companyCode: text('company_code').notNull().default('PRIMEWAY'), // PRIMEWAY | EDUNOVA
  entityTable: text('entity_table').notNull(),
  entityId: text('entity_id').notNull(),
  action: text('action').notNull(), // INSERT_JOURNAL | REVERSE_JOURNAL | SETTLE_AP | SETTLE_AR | RECONCILE_BANK | CLOSE_PERIOD
  actorUid: text('actor_uid').notNull(),
  actorEmail: text('actor_email').notNull(),
  idempotencyKey: text('idempotency_key'),
  previousState: text('previous_state'),
  newState: text('new_state').notNull(),
  checksum: text('checksum').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// Relations
export const journalEntriesRelations = relations(journalEntries, ({ many }) => ({
  lines: many(journalEntryLines),
}));

export const journalEntryLinesRelations = relations(journalEntryLines, ({ one }) => ({
  entry: one(journalEntries, {
    fields: [journalEntryLines.journalEntryId],
    references: [journalEntries.id],
  }),
  account: one(chartOfAccounts, {
    fields: [journalEntryLines.accountCode],
    references: [chartOfAccounts.code],
  }),
}));
