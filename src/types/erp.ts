export type CompanyCode = 'PRIMEWAY' | 'EDUNOVA';

export interface CompanyProfile {
  code: CompanyCode;
  name: string;
  shortName: string;
  subtitle: string;
  sector: string;
  nuit: string;
  location: string;
}

export const COMPANIES: Record<CompanyCode, CompanyProfile> = {
  PRIMEWAY: {
    code: 'PRIMEWAY',
    name: 'Primeway Invest e Logística',
    shortName: 'Primeway Invest e Logística',
    subtitle: 'Investimento Corporativo, Transporte & Logística Integrada · Maputo, Moçambique',
    sector: 'Investimento & Logística',
    nuit: '400892104',
    location: 'Maputo, República de Moçambique',
  },
  EDUNOVA: {
    code: 'EDUNOVA',
    name: 'Edunova Moçambique',
    shortName: 'Edunova Moçambique',
    subtitle: 'Sistema Integrado de Gestão Escolar · Educação & Tecnologia · Maputo, Moçambique',
    sector: 'Sistema Integrado de Gestão Escolar',
    nuit: '401129482',
    location: 'Maputo, República de Moçambique',
  },
};

export interface AccountItem {
  id: number;
  code: string;
  companyCode?: string;
  name: string;
  accountType: 'ASSET' | 'LIABILITY' | 'EQUITY' | 'REVENUE' | 'EXPENSE';
  normalBalance: 'DEBIT' | 'CREDIT';
  cashFlowCategory: string;
  currency: string;
  isReconcilable: boolean;
  debitTotal: string;
  creditTotal: string;
  netBalance: string;
}

export interface CostCenterItem {
  id: number;
  code: string;
  companyCode?: string;
  name: string;
  department: string;
  budgetLimit: string;
  currency: string;
}

export interface BankAccountItem {
  id: number;
  companyCode?: string;
  accountNumber: string;
  bankName: string;
  iban: string;
  currency: string;
  glAccountCode: string;
  currentBalance: string;
  lastReconciledAt: string | null;
}

export interface AccountingPeriodItem {
  id: number;
  periodCode: string;
  startDate: string;
  endDate: string;
  status: 'OPEN' | 'CLOSED' | 'LOCKED';
  closedBy: string | null;
  closedAt: string | null;
  closingChecksum: string | null;
}

export interface JournalLineItem {
  id: number;
  journalEntryId: number;
  lineNumber: number;
  accountCode: string;
  costCenterCode: string | null;
  description: string;
  debitTx: string;
  creditTx: string;
  debitBase: string;
  creditBase: string;
  reconciled: boolean;
  bankStatementLineId: number | null;
}

export interface JournalEntryItem {
  id: number;
  companyCode?: string;
  entryNumber: string;
  postingDate: string;
  periodCode: string;
  description: string;
  referenceDoc: string;
  sourceModule: string;
  status: 'POSTED' | 'REVERSED';
  baseCurrency: string;
  transactionCurrency: string;
  exchangeRate: string;
  totalDebit: string;
  totalCredit: string;
  reversedFromId: number | null;
  reversalEntryId: number | null;
  idempotencyKey: string | null;
  createdBy: string;
  createdAt: string;
  lines: JournalLineItem[];
}

export interface PayableInvoiceItem {
  id: number;
  companyCode?: string;
  invoiceNumber: string;
  vendorName: string;
  costCenterCode: string;
  expenseAccountCode: string;
  issueDate: string;
  dueDate: string;
  earlyDiscountDate: string | null;
  earlyDiscountRate: string;
  overduePenaltyRate: string;
  dailyInterestRate: string;
  currency: string;
  exchangeRate: string;
  originalAmount: string;
  paidAmount: string;
  discountTaken: string;
  penaltyApplied: string;
  status: 'OPEN' | 'PARTIAL' | 'PAID' | 'CANCELLED';
}

export interface ReceivableInvoiceItem {
  id: number;
  companyCode?: string;
  invoiceNumber: string;
  customerName: string;
  costCenterCode: string;
  revenueAccountCode: string;
  issueDate: string;
  dueDate: string;
  earlyDiscountDate: string | null;
  earlyDiscountRate: string;
  overduePenaltyRate: string;
  dailyInterestRate: string;
  currency: string;
  exchangeRate: string;
  originalAmount: string;
  receivedAmount: string;
  discountGiven: string;
  penaltyCharged: string;
  status: 'OPEN' | 'PARTIAL' | 'PAID' | 'CANCELLED';
}

export interface BankStatementLineItem {
  id: number;
  companyCode?: string;
  bankAccountId: number;
  externalFitId: string;
  transactionDate: string;
  description: string;
  referenceCode: string | null;
  amount: string;
  currency: string;
  status: 'UNMATCHED' | 'MATCHED' | 'RECONCILED';
  matchedJournalLineId: number | null;
  matchConfidence: number | null;
  matchReason: string | null;
  suggestedJournalLineId: number | null;
  suggestedConfidence: number;
  suggestedReason: string | null;
  matchedEntryNumber: string | null;
  matchedEntryDate: string | null;
  matchedEntryRef: string | null;
}

export interface AuditLogItem {
  id: number;
  companyCode?: string;
  entityTable: string;
  entityId: string;
  action: string;
  actorUid: string;
  actorEmail: string;
  idempotencyKey: string | null;
  previousState: string | null;
  newState: string;
  checksum: string;
  createdAt: string;
}

export interface IncomeStatementData {
  basis: 'ACCRUAL' | 'CASH';
  revenueItems: Array<{ code: string; name: string; amount: string }>;
  expenseItems: Array<{ code: string; name: string; amount: string }>;
  totalRevenue: string;
  totalExpense: string;
  netIncome: string;
}

export interface FinancialReportsData {
  accrualIncomeStatement: IncomeStatementData;
  cashIncomeStatement: IncomeStatementData;
  cashFlowStatement: {
    operatingInflows: string;
    operatingOutflows: string;
    netOperatingCashFlow: string;
    investingCashFlow: string;
    financingCashFlow: string;
    totalEndingCash: string;
  };
  cashFlowForecast: {
    currentCashBase: string;
    projectedArInflows: string;
    projectedApOutflows: string;
    projectedNetCashPosition: string;
  };
}

export interface ErpSnapshotData {
  company: CompanyProfile;
  accounts: AccountItem[];
  costCenters: CostCenterItem[];
  bankAccounts: BankAccountItem[];
  accountingPeriods: AccountingPeriodItem[];
  journalEntries: JournalEntryItem[];
  accountsPayable: PayableInvoiceItem[];
  accountsReceivable: ReceivableInvoiceItem[];
  bankStatementLines: BankStatementLineItem[];
  auditLogs: AuditLogItem[];
  reports: FinancialReportsData;
}

export function formatCurrencyDisplay(amount: string, currency: string = 'MZN'): string {
  const num = Number(amount);
  if (Number.isNaN(num)) return `${currency} ${amount}`;
  const formatted = new Intl.NumberFormat('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(num);
  return `${currency} ${formatted}`;
}
