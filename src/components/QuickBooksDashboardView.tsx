import React, { useState, useMemo } from 'react';
import {
  AccountItem,
  BankAccountItem,
  CompanyProfile,
  CostCenterItem,
  FinancialReportsData,
  JournalEntryItem,
  PayableInvoiceItem,
  ReceivableInvoiceItem,
  formatCurrencyDisplay,
} from '../types/erp.ts';
import { addMoney, normalizeNumericInput, subtractMoney } from '../lib/financial-engine.ts';
import {
  buildDreCsv,
  buildDrePdfBytes,
  buildInvoicePdfBytes,
  buildTrialBalanceCsv,
  buildTrialBalancePdfBytes,
  triggerFileDownload,
} from '../lib/report-exporter.ts';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Building2,
  CheckCircle2,
  AlertTriangle,
  Download,
  FileSpreadsheet,
  FileText,
  Landmark,
  Plus,
  Receipt,
  Trash2,
  Wallet,
} from 'lucide-react';

type QuickActionMode = 'INCOME_CASH' | 'EXPENSE_CASH' | 'INVOICE_AR' | 'BILL_AP';

interface QuickBooksDashboardViewProps {
  company: CompanyProfile;
  accounts: AccountItem[];
  costCenters: CostCenterItem[];
  bankAccounts: BankAccountItem[];
  journalEntries: JournalEntryItem[];
  payables: PayableInvoiceItem[];
  receivables: ReceivableInvoiceItem[];
  reports: FinancialReportsData;
  onPostJournalEntry: (payload: {
    idempotencyKey: string;
    entryDate: string;
    periodCode: string;
    description: string;
    sourceModule: string;
    referenceId: string;
    transactionCurrency: string;
    exchangeRateToBase: string;
    lines: {
      accountCode: string;
      costCenterCode: string;
      debitAmount: string;
      creditAmount: string;
      lineMemo: string;
    }[];
  }) => Promise<void>;
  onCreateInvoice: (payload: {
    kind: 'AP' | 'AR';
    invoiceNumber: string;
    counterpartyName: string;
    costCenterCode: string;
    glAccountCode: string;
    issueDate: string;
    periodCode: string;
    dueDate: string;
    earlyDiscountDate: string;
    earlyDiscountRate: string;
    overduePenaltyRate: string;
    dailyInterestRate: string;
    currency: string;
    exchangeRate: string;
    originalAmount: string;
  }) => Promise<void>;
  onSettleInvoice: (payload: {
    kind: 'AP' | 'AR';
    invoiceId: number;
    paymentDate: string;
    periodCode: string;
    settlementPrincipalAmount: string;
    bankGlAccountCode: string;
  }) => Promise<void>;
  onDeleteEntry: (entryId: number) => Promise<void>;
  onDeleteInvoice: (kind: 'AP' | 'AR', invoiceId: number) => Promise<void>;
  onNavigateTab: (tab: 'DASHBOARD' | 'AP_AR' | 'RECONCILIATION' | 'LEDGER' | 'REPORTS') => void;
}

export const QuickBooksDashboardView: React.FC<QuickBooksDashboardViewProps> = ({
  company,
  accounts,
  costCenters,
  bankAccounts,
  journalEntries,
  payables,
  receivables,
  reports,
  onPostJournalEntry,
  onCreateInvoice,
  onSettleInvoice,
  onDeleteEntry,
  onDeleteInvoice,
  onNavigateTab,
}) => {
  const [quickMode, setQuickMode] = useState<QuickActionMode>('INCOME_CASH');
  const [entryDate, setEntryDate] = useState('2026-11-03');
  const [dueDate, setDueDate] = useState('2026-11-30');
  const [descriptionOrEntity, setDescriptionOrEntity] = useState('');
  const [amountInput, setAmountInput] = useState('');
  const [bankAccountCode, setBankAccountCode] = useState('1010');
  const [categoryAccountCode, setCategoryAccountCode] = useState('4010');
  const [costCenterCode, setCostCenterCode] = useState(costCenters[0]?.code || '');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  const revenueAccounts = useMemo(
    () => accounts.filter((a) => a.accountType === 'REVENUE'),
    [accounts]
  );
  const expenseAccounts = useMemo(
    () => accounts.filter((a) => a.accountType === 'EXPENSE'),
    [accounts]
  );
  const cashAccounts = useMemo(
    () => accounts.filter((a) => a.code === '1010' || a.code === '1020'),
    [accounts]
  );

  // Switch default category account when switching mode
  const handleSelectQuickMode = (mode: QuickActionMode) => {
    setQuickMode(mode);
    setFeedback(null);
    if (mode === 'INCOME_CASH' || mode === 'INVOICE_AR') {
      setCategoryAccountCode(revenueAccounts[0]?.code || '4010');
    } else {
      setCategoryAccountCode(expenseAccounts[0]?.code || '5100');
    }
  };

  const handleQuickSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);

    const parsedAmount = Number(normalizeNumericInput(amountInput));
    if (!descriptionOrEntity.trim() || Number.isNaN(parsedAmount) || parsedAmount <= 0) {
      setFeedback({
        type: 'error',
        message: 'Preencha a descrição/entidade e um valor válido em Meticais (MZN).',
      });
      return;
    }

    const formattedAmount = parsedAmount.toFixed(4);
    const activeCostCenter = costCenterCode || costCenters[0]?.code || 'CC-OPS';
    const prefix = company.code === 'EDUNOVA' ? 'ED' : 'PW';

    setBusy(true);
    try {
      if (quickMode === 'INCOME_CASH') {
        await onPostJournalEntry({
          idempotencyKey: `qb-inc-${company.code.toLowerCase()}-${Date.now()}`,
          entryDate,
          periodCode: entryDate.slice(0, 7),
          description: descriptionOrEntity.trim(),
          sourceModule: 'QUICK_ENTRY_INCOME',
          referenceId: `REC-${prefix}-${Date.now().toString().slice(-4)}`,
          transactionCurrency: 'MZN',
          exchangeRateToBase: '1.00000000',
          lines: [
            {
              accountCode: bankAccountCode,
              costCenterCode: activeCostCenter,
              debitAmount: formattedAmount,
              creditAmount: '0.0000',
              lineMemo: `Entrada em banco (${bankAccountCode}) — ${descriptionOrEntity.trim()}`,
            },
            {
              accountCode: categoryAccountCode,
              costCenterCode: activeCostCenter,
              debitAmount: '0.0000',
              creditAmount: formattedAmount,
              lineMemo: `Receita operacional (${categoryAccountCode}) — ${descriptionOrEntity.trim()}`,
            },
          ],
        });
        setFeedback({
          type: 'success',
          message: `Receita "${descriptionOrEntity.trim()}" (${formatCurrencyDisplay(formattedAmount, 'MZN')}) registada com sucesso na conta ${bankAccountCode} e no Diário Geral.`,
        });
      } else if (quickMode === 'EXPENSE_CASH') {
        await onPostJournalEntry({
          idempotencyKey: `qb-exp-${company.code.toLowerCase()}-${Date.now()}`,
          entryDate,
          periodCode: entryDate.slice(0, 7),
          description: descriptionOrEntity.trim(),
          sourceModule: 'QUICK_ENTRY_EXPENSE',
          referenceId: `DESP-${prefix}-${Date.now().toString().slice(-4)}`,
          transactionCurrency: 'MZN',
          exchangeRateToBase: '1.00000000',
          lines: [
            {
              accountCode: categoryAccountCode,
              costCenterCode: activeCostCenter,
              debitAmount: formattedAmount,
              creditAmount: '0.0000',
              lineMemo: `Gasto operacional (${categoryAccountCode}) — ${descriptionOrEntity.trim()}`,
            },
            {
              accountCode: bankAccountCode,
              costCenterCode: activeCostCenter,
              debitAmount: '0.0000',
              creditAmount: formattedAmount,
              lineMemo: `Saída de banco (${bankAccountCode}) — ${descriptionOrEntity.trim()}`,
            },
          ],
        });
        setFeedback({
          type: 'success',
          message: `Despesa "${descriptionOrEntity.trim()}" (${formatCurrencyDisplay(formattedAmount, 'MZN')}) paga pela conta ${bankAccountCode} e contabilizada com sucesso.`,
        });
      } else if (quickMode === 'INVOICE_AR') {
        const invNum = `FACT-${prefix}-AR-${String(receivables.length + 1).padStart(3, '0')}`;
        await onCreateInvoice({
          kind: 'AR',
          invoiceNumber: invNum,
          counterpartyName: descriptionOrEntity.trim(),
          costCenterCode: activeCostCenter,
          glAccountCode: categoryAccountCode,
          issueDate: entryDate,
          periodCode: entryDate.slice(0, 7),
          dueDate,
          earlyDiscountDate: entryDate,
          earlyDiscountRate: '0.0000',
          overduePenaltyRate: '0.0200',
          dailyInterestRate: '0.000333',
          currency: 'MZN',
          exchangeRate: '1.00000000',
          originalAmount: formattedAmount,
        });
        setFeedback({
          type: 'success',
          message: `Factura de Cliente ${invNum} (${descriptionOrEntity.trim()}) no valor de ${formatCurrencyDisplay(formattedAmount, 'MZN')} emitida com sucesso.`,
        });
      } else if (quickMode === 'BILL_AP') {
        const invNum = `FACT-${prefix}-AP-${String(payables.length + 1).padStart(3, '0')}`;
        await onCreateInvoice({
          kind: 'AP',
          invoiceNumber: invNum,
          counterpartyName: descriptionOrEntity.trim(),
          costCenterCode: activeCostCenter,
          glAccountCode: categoryAccountCode,
          issueDate: entryDate,
          periodCode: entryDate.slice(0, 7),
          dueDate,
          earlyDiscountDate: entryDate,
          earlyDiscountRate: '0.0000',
          overduePenaltyRate: '0.0200',
          dailyInterestRate: '0.000333',
          currency: 'MZN',
          exchangeRate: '1.00000000',
          originalAmount: formattedAmount,
        });
        setFeedback({
          type: 'success',
          message: `Conta a Pagar ${invNum} (${descriptionOrEntity.trim()}) no valor de ${formatCurrencyDisplay(formattedAmount, 'MZN')} registada com sucesso.`,
        });
      }

      setDescriptionOrEntity('');
      setAmountInput('');
    } catch (err: any) {
      setFeedback({
        type: 'error',
        message: err.message || 'Não foi possível guardar o registo rápido.',
      });
    } finally {
      setBusy(false);
    }
  };

  // Calculate visual bar percentages for Income vs Expense
  const totalRevenueNum = Number(reports.accrualIncomeStatement.totalRevenue) || 0;
  const totalExpenseNum = Number(reports.accrualIncomeStatement.totalExpense) || 0;
  const maxBar = Math.max(totalRevenueNum, totalExpenseNum, 1);
  const revPercent = Math.min(100, Math.round((totalRevenueNum / maxBar) * 100));
  const expPercent = Math.min(100, Math.round((totalExpenseNum / maxBar) * 100));

  const handleQuickExport = (report: 'DRE' | 'BALANCETE', format: 'PDF' | 'CSV') => {
    const emissionDate = new Date().toISOString().slice(0, 10);
    const slug = company.code.toLowerCase();
    if (report === 'DRE') {
      if (format === 'CSV') {
        const csv = buildDreCsv(company, reports, 'ACCRUAL', emissionDate);
        triggerFileDownload(
          csv,
          `DRE_${slug}_NUIT_${company.nuit}_${emissionDate}.csv`,
          'text/csv;charset=utf-8;'
        );
      } else {
        const pdf = buildDrePdfBytes(company, reports, 'ACCRUAL', emissionDate);
        triggerFileDownload(
          pdf,
          `DRE_${slug}_NUIT_${company.nuit}_${emissionDate}.pdf`,
          'application/pdf'
        );
      }
    } else {
      if (format === 'CSV') {
        const csv = buildTrialBalanceCsv(company, accounts, emissionDate);
        triggerFileDownload(
          csv,
          `Balancete_${slug}_NUIT_${company.nuit}_${emissionDate}.csv`,
          'text/csv;charset=utf-8;'
        );
      } else {
        const pdf = buildTrialBalancePdfBytes(company, accounts, emissionDate);
        triggerFileDownload(
          pdf,
          `Balancete_${slug}_NUIT_${company.nuit}_${emissionDate}.pdf`,
          'application/pdf'
        );
      }
    }
  };

  return (
    <div className="space-y-8">
      {feedback && (
        <div
          role={feedback.type === 'error' ? 'alert' : 'status'}
          className={`flex items-center justify-between gap-4 px-4 py-3 border rounded-lg text-sm ${
            feedback.type === 'error'
              ? 'border-red-200 bg-red-50 text-red-900'
              : 'border-emerald-200 bg-emerald-50 text-emerald-900'
          }`}
        >
          <div className="flex items-center gap-2.5">
            {feedback.type === 'error' ? (
              <AlertTriangle className="w-4 h-4 text-red-600 shrink-0" />
            ) : (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            )}
            <span>{feedback.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-xs font-medium underline whitespace-nowrap shrink-0"
          >
            Fechar
          </button>
        </div>
      )}

      {/* 1. QUICKBOOKS-STYLE 1-STEP QUICK ENTRY COMPOSER */}
      <section
        aria-label="Registo Rápido QuickBooks"
        className="border-2 border-slate-900 rounded-xl bg-white p-6 space-y-5 shadow-xs"
      >
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4">
          <div>
            <div className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-emerald-800 mb-1">
              <Plus className="w-3.5 h-3.5" />
              Registo Rápido Simplificado ({company.shortName})
            </div>
            <h2 className="text-base font-bold text-slate-900">
              O que pretende registar hoje em {company.name}?
            </h2>
            <p className="text-xs text-slate-500">
              Registe vendas, despesas ou facturas em 1 passo — o sistema gera automaticamente a partida dobrada PGC-NIRF.
            </p>
          </div>

          {/* 4 Essential Action Mode Pills */}
          <div className="flex flex-wrap items-center gap-1.5 bg-slate-100 p-1.5 rounded-xl">
            <button
              type="button"
              data-testid="qb-mode-income"
              onClick={() => handleSelectQuickMode('INCOME_CASH')}
              className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg transition-all whitespace-nowrap ${
                quickMode === 'INCOME_CASH'
                  ? 'bg-emerald-700 text-white shadow-xs'
                  : 'text-slate-700 hover:text-slate-900'
              }`}
            >
              <ArrowDownLeft className="w-3.5 h-3.5" />
              + Receita / Venda à Vista
            </button>
            <button
              type="button"
              data-testid="qb-mode-expense"
              onClick={() => handleSelectQuickMode('EXPENSE_CASH')}
              className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg transition-all whitespace-nowrap ${
                quickMode === 'EXPENSE_CASH'
                  ? 'bg-slate-900 text-white shadow-xs'
                  : 'text-slate-700 hover:text-slate-900'
              }`}
            >
              <ArrowUpRight className="w-3.5 h-3.5" />
              + Despesa / Gasto Pago
            </button>
            <button
              type="button"
              data-testid="qb-mode-invoice-ar"
              onClick={() => handleSelectQuickMode('INVOICE_AR')}
              className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg transition-all whitespace-nowrap ${
                quickMode === 'INVOICE_AR'
                  ? 'bg-slate-900 text-white shadow-xs'
                  : 'text-slate-700 hover:text-slate-900'
              }`}
            >
              <Receipt className="w-3.5 h-3.5" />
              + Emitir Factura a Cliente
            </button>
            <button
              type="button"
              data-testid="qb-mode-bill-ap"
              onClick={() => handleSelectQuickMode('BILL_AP')}
              className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg transition-all whitespace-nowrap ${
                quickMode === 'BILL_AP'
                  ? 'bg-slate-900 text-white shadow-xs'
                  : 'text-slate-700 hover:text-slate-900'
              }`}
            >
              <FileText className="w-3.5 h-3.5" />
              + Conta a Pagar (Fornecedor)
            </button>
          </div>
        </div>

        <form onSubmit={handleQuickSubmit} className="grid grid-cols-1 md:grid-cols-12 gap-4 items-end">
          <div className="md:col-span-4">
            <label
              htmlFor="qb-description-input"
              className="block text-xs font-medium text-slate-700 mb-1"
            >
              {quickMode === 'INCOME_CASH'
                ? 'Descrição da Receita / Serviço Prestado'
                : quickMode === 'EXPENSE_CASH'
                ? 'Descrição da Despesa / Pagamento'
                : quickMode === 'INVOICE_AR'
                ? 'Nome do Cliente / Instituição'
                : 'Nome do Fornecedor / Credor'}
            </label>
            <input
              id="qb-description-input"
              data-testid="qb-description-input"
              type="text"
              value={descriptionOrEntity}
              onChange={(e) => setDescriptionOrEntity(e.target.value)}
              placeholder={
                company.code === 'EDUNOVA'
                  ? quickMode === 'INCOME_CASH' || quickMode === 'INVOICE_AR'
                    ? 'Ex: Mensalidades Escolares / Licenciamento SIGE'
                    : 'Ex: Servidores Cloud, Internet ou INSS'
                  : quickMode === 'INCOME_CASH' || quickMode === 'INVOICE_AR'
                  ? 'Ex: Transporte Marítimo / Frete Corredor Maputo'
                  : 'Ex: Combustível Frota, Portagens, Despacho ou INSS'
              }
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:border-slate-900"
              required
            />
          </div>

          <div className="md:col-span-3">
            <label
              htmlFor="qb-category-select"
              className="block text-xs font-medium text-slate-700 mb-1"
            >
              {quickMode === 'INCOME_CASH' || quickMode === 'INVOICE_AR'
                ? 'Categoria de Receita (PGC)'
                : 'Categoria de Despesa (PGC)'}
            </label>
            <select
              id="qb-category-select"
              data-testid="qb-category-select"
              value={categoryAccountCode}
              onChange={(e) => setCategoryAccountCode(e.target.value)}
              className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg bg-white"
            >
              {(quickMode === 'INCOME_CASH' || quickMode === 'INVOICE_AR'
                ? revenueAccounts
                : expenseAccounts
              ).map((acc) => (
                <option key={acc.code} value={acc.code}>
                  {acc.code} — {acc.name}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-2">
            {quickMode === 'INCOME_CASH' || quickMode === 'EXPENSE_CASH' ? (
              <>
                <label
                  htmlFor="qb-bank-select"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  Conta Bancária
                </label>
                <select
                  id="qb-bank-select"
                  data-testid="qb-bank-select"
                  value={bankAccountCode}
                  onChange={(e) => setBankAccountCode(e.target.value)}
                  className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg bg-white"
                >
                  {cashAccounts.map((b) => (
                    <option key={b.code} value={b.code}>
                      {b.code} — {b.name}
                    </option>
                  ))}
                </select>
              </>
            ) : (
              <>
                <label
                  htmlFor="qb-due-date"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  Data de Vencimento
                </label>
                <input
                  id="qb-due-date"
                  type="date"
                  value={dueDate}
                  onChange={(e) => setDueDate(e.target.value)}
                  className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg"
                />
              </>
            )}
          </div>

          <div className="md:col-span-3">
            <label
              htmlFor="qb-amount-input"
              className="block text-xs font-semibold text-slate-900 mb-1"
            >
              Valor em Meticais (MZN)
            </label>
            <div className="flex items-center gap-2">
              <input
                id="qb-amount-input"
                data-testid="qb-amount-input"
                type="text"
                value={amountInput}
                onChange={(e) => setAmountInput(e.target.value)}
                placeholder="Ex: 45000.00"
                className="w-full px-3 py-2 text-xs font-mono font-semibold border-2 border-slate-900 rounded-lg"
                required
              />
              <button
                type="submit"
                data-testid="qb-submit-btn"
                disabled={busy}
                className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                {busy ? 'A guardar...' : 'Guardar'}
              </button>
            </div>
          </div>
        </form>
      </section>

      {/* 2. QUICKBOOKS VISUAL P&L (RECEITAS VS DESPESAS) & BANK ACCOUNTS */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left 7 cols: Resultado Líquido + Visual Bars + Direct Statutory Export */}
        <section className="lg:col-span-7 border border-slate-200 rounded-xl bg-white p-6 flex flex-col justify-between space-y-6">
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-4">
            <div>
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                Demonstração de Resultados (PGC-NIRF)
              </span>
              <h3 className="text-lg font-bold text-slate-900 mt-0.5">
                Lucro Líquido: {formatCurrencyDisplay(reports.accrualIncomeStatement.netIncome, 'MZN')}
              </h3>
              <p className="text-xs text-slate-500">
                {company.name} · NUIT: {company.nuit}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                data-testid="qb-export-dre-pdf"
                onClick={() => handleQuickExport('DRE', 'PDF')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                DRE (PDF)
              </button>
              <button
                type="button"
                data-testid="qb-export-dre-csv"
                onClick={() => handleQuickExport('DRE', 'CSV')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap"
              >
                <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-700" />
                DRE (CSV)
              </button>
              <button
                type="button"
                data-testid="qb-export-balancete-pdf"
                onClick={() => handleQuickExport('BALANCETE', 'PDF')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap"
              >
                <FileText className="w-3.5 h-3.5" />
                Balancete (PDF)
              </button>
            </div>
          </div>

          {/* Visual Income vs Expenses Bars */}
          <div className="space-y-4">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-slate-700">
                  Total de Receitas & Vendas (Classe 4 PGC)
                </span>
                <span className="font-mono font-bold text-emerald-700">
                  {formatCurrencyDisplay(reports.accrualIncomeStatement.totalRevenue, 'MZN')}
                </span>
              </div>
              <div className="w-full h-3 bg-slate-100 rounded-full overflow-hidden">
                <div
                  className="h-full bg-emerald-600 rounded-full transition-all duration-300"
                  style={{ width: `${totalRevenueNum > 0 ? Math.max(revPercent, 6) : 0}%` }}
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-slate-700">
                  Total de Despesas & Gastos (Classe 5 PGC)
                </span>
                <span className="font-mono font-bold text-rose-700">
                  {formatCurrencyDisplay(reports.accrualIncomeStatement.totalExpense, 'MZN')}
                </span>
              </div>
              <div className="w-full h-3 bg-slate-100 rounded-full overflow-hidden">
                <div
                  className="h-full bg-rose-600 rounded-full transition-all duration-300"
                  style={{ width: `${totalExpenseNum > 0 ? Math.max(expPercent, 6) : 0}%` }}
                />
              </div>
            </div>
          </div>

          <div className="flex items-center justify-between pt-3 border-t border-slate-200 text-xs text-slate-600">
            <span>
              Entradas em Caixa: <strong className="font-mono text-slate-900">{formatCurrencyDisplay(reports.cashFlowStatement.operatingInflows, 'MZN')}</strong>
            </span>
            <span>
              Saídas de Caixa: <strong className="font-mono text-slate-900">{formatCurrencyDisplay(reports.cashFlowStatement.operatingOutflows, 'MZN')}</strong>
            </span>
            <button
              type="button"
              onClick={() => onNavigateTab('REPORTS')}
              className="font-semibold text-slate-900 underline hover:text-slate-700"
            >
              Ver Relatórios Completos →
            </button>
          </div>
        </section>

        {/* Right 5 cols: Contas Bancárias em Moçambique (Millennium bim & Standard Bank) */}
        <section className="lg:col-span-5 border border-slate-200 rounded-xl bg-white p-6 flex flex-col justify-between space-y-4">
          <div className="flex items-center justify-between border-b border-slate-200 pb-3.5">
            <div className="flex items-center gap-2">
              <Landmark className="w-4 h-4 text-slate-800" />
              <h3 className="text-sm font-bold text-slate-900">
                Contas Bancárias ({company.shortName})
              </h3>
            </div>
            <button
              type="button"
              onClick={() => onNavigateTab('RECONCILIATION')}
              className="text-xs font-semibold text-slate-700 hover:text-slate-900 underline"
            >
              Reconciliar Bancos →
            </button>
          </div>

          <div className="space-y-3">
            {bankAccounts.map((bank) => {
              const glAcc = accounts.find((a) => a.code === bank.glAccountCode);
              const liveBalance = glAcc ? glAcc.currentBalance : bank.currentBalance;
              return (
                <div
                  key={bank.id}
                  className="p-3.5 border border-slate-200 rounded-xl bg-slate-50/60 flex items-center justify-between gap-4"
                >
                  <div className="space-y-0.5">
                    <div className="text-xs font-bold text-slate-900">
                      {bank.bankName} ({bank.glAccountCode})
                    </div>
                    <div className="text-[11px] font-mono text-slate-500">
                      IBAN: {bank.accountNumberMasked}
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-sm font-mono font-bold tabular-nums text-slate-900">
                      {formatCurrencyDisplay(liveBalance, 'MZN')}
                    </div>
                    <div className="text-[10px] text-slate-500">Saldo Contabilístico</div>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="pt-2 border-t border-slate-200 flex items-center justify-between text-xs">
            <span className="font-medium text-slate-600 flex items-center gap-1.5">
              <Wallet className="w-3.5 h-3.5 text-slate-700" />
              Disponibilidade Total em MZN:
            </span>
            <span className="font-mono font-bold text-slate-900">
              {formatCurrencyDisplay(reports.cashFlowStatement.totalEndingCash, 'MZN')}
            </span>
          </div>
        </section>
      </div>

      {/* 3. OPEN INVOICES & RECENT TRANSACTIONS (2-COLUMN ESSENTIAL WORKSPACE) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Facturas de Clientes (AR) & Fornecedores (AP) */}
        <section className="lg:col-span-6 border border-slate-200 rounded-xl bg-white overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                Facturas de Clientes & Contas a Pagar ({receivables.length + payables.length})
              </h3>
              <p className="text-xs text-slate-500">
                Liquide em 1 clique, baixe o PDF oficial com NUIT ou elimine registos
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigateTab('AP_AR')}
              className="text-xs font-semibold text-slate-900 underline"
            >
              Gerir Todas →
            </button>
          </div>

          {receivables.length === 0 && payables.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">
              Nenhuma factura de cliente ou fornecedor registada em {company.shortName}.
            </div>
          ) : (
            <div className="divide-y divide-slate-200 text-xs">
              {[
                ...receivables.map((r) => ({ ...r, kind: 'AR' as const, entity: r.customerName, settled: r.receivedAmount })),
                ...payables.map((p) => ({ ...p, kind: 'AP' as const, entity: p.vendorName, settled: p.paidAmount })),
              ].map((inv) => {
                const openBal = subtractMoney(inv.originalAmount, inv.settled);
                return (
                  <div
                    key={`${inv.kind}-${inv.id}`}
                    className="p-4 flex flex-wrap items-center justify-between gap-3 hover:bg-slate-50/70"
                  >
                    <div className="space-y-0.5">
                      <div className="flex items-center gap-2">
                        <span
                          className={`px-1.5 py-0.5 text-[10px] font-bold rounded ${
                            inv.kind === 'AR'
                              ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                              : 'bg-amber-50 text-amber-800 border border-amber-200'
                          }`}
                        >
                          {inv.kind === 'AR' ? 'CLIENTE (AR)' : 'FORNECEDOR (AP)'}
                        </span>
                        <span className="font-mono font-bold text-slate-900">
                          {inv.invoiceNumber}
                        </span>
                        <span className="font-semibold text-slate-900">{inv.entity}</span>
                      </div>
                      <div className="text-[11px] text-slate-500">
                        Vencimento: {inv.dueDate} · Estado: <strong>{inv.status}</strong> · Em aberto:{' '}
                        <strong className="font-mono text-slate-800">
                          {formatCurrencyDisplay(openBal, 'MZN')}
                        </strong>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5">
                      {inv.status !== 'PAID' && Number(openBal) > 0 && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={async () => {
                            setBusy(true);
                            setFeedback(null);
                            try {
                              await onSettleInvoice({
                                kind: inv.kind,
                                invoiceId: inv.id,
                                paymentDate: '2026-11-03',
                                periodCode: '2026-11',
                                settlementPrincipalAmount: openBal,
                                bankGlAccountCode: '1010',
                              });
                              setFeedback({
                                type: 'success',
                                message: `Factura ${inv.invoiceNumber} liquidada na conta Millennium bim (1010).`,
                              });
                            } catch (err: any) {
                              setFeedback({
                                type: 'error',
                                message: err.message || 'Erro ao liquidar factura.',
                              });
                            } finally {
                              setBusy(false);
                            }
                          }}
                          className="px-2.5 py-1 text-[11px] font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-md whitespace-nowrap"
                        >
                          {inv.kind === 'AR' ? 'Receber' : 'Pagar'}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          const pdfBytes = buildInvoicePdfBytes(
                            company,
                            inv,
                            inv.kind,
                            new Date().toISOString().slice(0, 10)
                          );
                          triggerFileDownload(
                            pdfBytes,
                            `${inv.invoiceNumber}_${company.code}_NUIT_${company.nuit}.pdf`,
                            'application/pdf'
                          );
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md whitespace-nowrap"
                      >
                        <Download className="w-3 h-3" />
                        PDF
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={async () => {
                          setBusy(true);
                          try {
                            await onDeleteInvoice(inv.kind, inv.id);
                          } finally {
                            setBusy(false);
                          }
                        }}
                        className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-red-700 bg-white border border-red-200 hover:bg-red-50 rounded-md"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Últimos Movimentos Contabilísticos Registados */}
        <section className="lg:col-span-6 border border-slate-200 rounded-xl bg-white overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                Últimos Movimentos Registados ({journalEntries.length})
              </h3>
              <p className="text-xs text-slate-500">
                Histórico de receitas, despesas e liquidações em {company.shortName}
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigateTab('LEDGER')}
              className="text-xs font-semibold text-slate-900 underline"
            >
              Abrir Diário & Balancete →
            </button>
          </div>

          {journalEntries.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">
              Nenhum movimento registado em {company.shortName}. Use o formulário de Registo Rápido acima para começar.
            </div>
          ) : (
            <div className="divide-y divide-slate-200 text-xs">
              {journalEntries.slice(0, 6).map((je) => {
                let totalEntryMzn = '0.0000';
                for (const l of je.lines) {
                  totalEntryMzn = addMoney(totalEntryMzn, l.debitBase);
                }
                return (
                  <div
                    key={je.id}
                    className="p-4 flex flex-wrap items-center justify-between gap-3 hover:bg-slate-50/70"
                  >
                    <div className="space-y-0.5">
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-bold text-slate-900">
                          {je.entryNumber}
                        </span>
                        <span className="font-semibold text-slate-900">
                          {je.description}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-500">
                        Data: {je.entryDate} · Contas:{' '}
                        {je.lines.map((l) => `${l.accountCode}`).join(' ↔ ')}
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <span className="font-mono font-bold text-slate-900">
                        {formatCurrencyDisplay(totalEntryMzn, 'MZN')}
                      </span>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={async () => {
                          setBusy(true);
                          try {
                            await onDeleteEntry(je.id);
                          } finally {
                            setBusy(false);
                          }
                        }}
                        className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-red-700 bg-white border border-red-200 hover:bg-red-50 rounded-md"
                        title="Eliminar registo"
                      >
                        <Trash2 className="w-3 h-3" />
                        Eliminar
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
