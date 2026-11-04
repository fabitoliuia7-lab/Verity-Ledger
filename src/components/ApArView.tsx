import React, { useState, useMemo, useEffect, useRef } from 'react';
import {
  AccountItem,
  CompanyProfile,
  CostCenterItem,
  PayableInvoiceItem,
  ReceivableInvoiceItem,
  formatCurrencyDisplay,
} from '../types/erp.ts';
import {
  calculateInvoiceSettlement,
  normalizeNumericInput,
  subtractMoney,
} from '../lib/financial-engine.ts';
import {
  buildInvoicePdfBytes,
  triggerFileDownload,
} from '../lib/report-exporter.ts';
import { Calculator, CheckCircle2, AlertTriangle, Plus, FileText, Trash2, Download } from 'lucide-react';

interface ApArViewProps {
  company: CompanyProfile;
  accounts: AccountItem[];
  costCenters: CostCenterItem[];
  payables: PayableInvoiceItem[];
  receivables: ReceivableInvoiceItem[];
  onSettleInvoice: (payload: {
    kind: 'AP' | 'AR';
    invoiceId: number;
    paymentDate: string;
    periodCode: string;
    settlementPrincipalAmount: string;
    bankGlAccountCode: string;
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
  onDeleteInvoice: (kind: 'AP' | 'AR', invoiceId: number) => Promise<void>;
}

export const ApArView: React.FC<ApArViewProps> = ({
  company,
  accounts,
  costCenters,
  payables,
  receivables,
  onSettleInvoice,
  onCreateInvoice,
  onDeleteInvoice,
}) => {
  const formRef = useRef<HTMLElement | null>(null);
  const [ledgerMode, setLedgerMode] = useState<'AP' | 'AR'>('AR');
  const [selectedInvoiceId, setSelectedInvoiceId] = useState<number>(() =>
    receivables[0]?.id || payables[0]?.id || 0
  );
  const [paymentDate, setPaymentDate] = useState('2026-11-03');
  const [settlementAmount, setSettlementAmount] = useState<string>('0.0000');
  const [bankGlAccountCode, setBankGlAccountCode] = useState('1010');
  const [showNewInvoiceForm, setShowNewInvoiceForm] = useState<boolean>(true);

  const defaultCostCenter = costCenters[0]?.code || '';

  const [newInvNumber, setNewInvNumber] = useState(() => {
    const prefix = company.code === 'EDUNOVA' ? 'ED' : 'PW';
    return `FACT-${prefix}-AR-${String(receivables.length + 1).padStart(3, '0')}`;
  });
  const [newCounterparty, setNewCounterparty] = useState('');
  const [newCostCenter, setNewCostCenter] = useState(defaultCostCenter);
  const [newGlCode, setNewGlCode] = useState('4010');
  const [newIssueDate, setNewIssueDate] = useState('2026-11-03');
  const [newDueDate, setNewDueDate] = useState('2026-11-30');
  const [newDiscountDate, setNewDiscountDate] = useState('2026-11-12');
  const [newAmount, setNewAmount] = useState('');

  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  const activeList = ledgerMode === 'AP' ? payables : receivables;

  // Update defaults when switching company or switching between AR and AP
  useEffect(() => {
    setNewCostCenter(costCenters[0]?.code || '');
    setNewGlCode(ledgerMode === 'AP' ? '5100' : '4010');
  }, [company.code, ledgerMode]);

  useEffect(() => {
    const prefix = company.code === 'EDUNOVA' ? 'ED' : 'PW';
    const nextIdx = (ledgerMode === 'AP' ? payables.length : receivables.length) + 1;
    setNewInvNumber(`FACT-${prefix}-${ledgerMode}-${String(nextIdx).padStart(3, '0')}`);
  }, [company.code, ledgerMode, payables.length, receivables.length]);

  const selectedInvoice = useMemo(() => {
    const found = activeList.find((item) => item.id === selectedInvoiceId);
    return found || activeList[0] || null;
  }, [activeList, selectedInvoiceId]);

  useEffect(() => {
    if (selectedInvoice) {
      const settled =
        ledgerMode === 'AP'
          ? (selectedInvoice as PayableInvoiceItem).paidAmount
          : (selectedInvoice as ReceivableInvoiceItem).receivedAmount;
      const rem = subtractMoney(selectedInvoice.originalAmount, settled);
      setSettlementAmount(Number(rem) > 0 ? rem : selectedInvoice.originalAmount);
    } else {
      setSettlementAmount('0.0000');
    }
  }, [selectedInvoice, ledgerMode]);

  const handleSelectInvoice = (
    inv: PayableInvoiceItem | ReceivableInvoiceItem,
    kind: 'AP' | 'AR'
  ) => {
    setLedgerMode(kind);
    setSelectedInvoiceId(inv.id);
    const settled =
      kind === 'AP'
        ? (inv as PayableInvoiceItem).paidAmount
        : (inv as ReceivableInvoiceItem).receivedAmount;
    const rem = subtractMoney(inv.originalAmount, settled);
    setSettlementAmount(Number(rem) > 0 ? rem : inv.originalAmount);
  };

  const liveSettlementPreview = useMemo(() => {
    if (!selectedInvoice) return null;
    const settled =
      ledgerMode === 'AP'
        ? (selectedInvoice as PayableInvoiceItem).paidAmount
        : (selectedInvoice as ReceivableInvoiceItem).receivedAmount;

    try {
      return calculateInvoiceSettlement({
        kind: ledgerMode,
        invoiceNumber: selectedInvoice.invoiceNumber,
        originalAmount: selectedInvoice.originalAmount,
        alreadySettledAmount: settled,
        settlementPrincipalAmount: settlementAmount || '0.0000',
        paymentDate,
        dueDate: selectedInvoice.dueDate,
        earlyDiscountDate: selectedInvoice.earlyDiscountDate,
        earlyDiscountRate: selectedInvoice.earlyDiscountRate,
        overduePenaltyRate: selectedInvoice.overduePenaltyRate,
        dailyInterestRate: selectedInvoice.dailyInterestRate,
        exchangeRate: selectedInvoice.exchangeRate,
        bankGlAccountCode,
        controlGlAccountCode: ledgerMode === 'AP' ? '2010' : '1200',
        discountGlAccountCode: ledgerMode === 'AP' ? '4050' : '5050',
        penaltyGlAccountCode: ledgerMode === 'AP' ? '5300' : '4060',
        costCenterCode: selectedInvoice.costCenterCode,
      });
    } catch (err: any) {
      return { error: err.message || 'Não foi possível calcular a liquidação.' };
    }
  }, [selectedInvoice, ledgerMode, settlementAmount, paymentDate, bankGlAccountCode]);

  const handleExecuteSettlement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedInvoice) return;
    setFeedback(null);
    setBusy(true);
    try {
      await onSettleInvoice({
        kind: ledgerMode,
        invoiceId: selectedInvoice.id,
        paymentDate,
        periodCode: paymentDate.slice(0, 7),
        settlementPrincipalAmount: settlementAmount,
        bankGlAccountCode,
      });
      setFeedback({
        type: 'success',
        message: `Factura ${selectedInvoice.invoiceNumber} liquidada e registada no Diário Geral (${company.name}).`,
      });
    } catch (err: any) {
      setFeedback({
        type: 'error',
        message: err.message || 'Falha na liquidação da factura.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleCreateNewInvoice = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);

    const parsedAmount = Number(normalizeNumericInput(newAmount));
    if (!newCounterparty.trim() || Number.isNaN(parsedAmount) || parsedAmount <= 0) {
      setFeedback({
        type: 'error',
        message: 'Preencha o nome do cliente/fornecedor e um valor de factura válido em MZN.',
      });
      return;
    }

    setBusy(true);
    try {
      const normalizedAmount = parsedAmount.toFixed(4);
      await onCreateInvoice({
        kind: ledgerMode,
        invoiceNumber: newInvNumber.trim(),
        counterpartyName: newCounterparty.trim(),
        costCenterCode: newCostCenter || defaultCostCenter,
        glAccountCode: newGlCode,
        issueDate: newIssueDate,
        periodCode: newIssueDate.slice(0, 7),
        dueDate: newDueDate,
        earlyDiscountDate: newDiscountDate,
        earlyDiscountRate: '0.0200',
        overduePenaltyRate: '0.0200',
        dailyInterestRate: '0.000333',
        currency: 'MZN',
        exchangeRate: '1.00000000',
        originalAmount: normalizedAmount,
      });
      setFeedback({
        type: 'success',
        message: `Factura ${newInvNumber} (${newCounterparty}) emitida e contabilizada com sucesso em ${company.name}.`,
      });
      const prefix = company.code === 'EDUNOVA' ? 'ED' : 'PW';
      setNewInvNumber(
        `FACT-${prefix}-${ledgerMode}-${String(activeList.length + 2).padStart(3, '0')}`
      );
      setNewCounterparty('');
      setNewAmount('');
    } catch (err: any) {
      setFeedback({
        type: 'error',
        message: err.message || 'Não foi possível registar a factura.',
      });
    } finally {
      setBusy(false);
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

      {/* Header & Mode Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">
            Contas a Receber (Clientes) & Contas a Pagar (Fornecedores) — {company.shortName}
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Gestão de Facturação, Pagamentos Parciais, Descontos de Pronto Pagamento e Juros de Mora em MZN
          </p>
        </div>

        <div className="flex items-center gap-3">
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
            <button
              type="button"
              onClick={() => {
                setLedgerMode('AR');
                const openAr =
                  receivables.find((r) => r.status !== 'PAID') || receivables[0];
                if (openAr) handleSelectInvoice(openAr, 'AR');
              }}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                ledgerMode === 'AR'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Contas a Receber ({receivables.length})
            </button>
            <button
              type="button"
              onClick={() => {
                setLedgerMode('AP');
                const openAp = payables.find((p) => p.status !== 'PAID') || payables[0];
                if (openAp) handleSelectInvoice(openAp, 'AP');
              }}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                ledgerMode === 'AP'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Contas a Pagar ({payables.length})
            </button>
          </div>

          <button
            type="button"
            onClick={() => setShowNewInvoiceForm(!showNewInvoiceForm)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            {showNewInvoiceForm
              ? 'Ocultar Formulário'
              : ledgerMode === 'AR'
              ? 'Emitir Factura de Cliente (AR)'
              : 'Registar Factura de Fornecedor (AP)'}
          </button>
        </div>
      </div>

      {/* Create New AP/AR Invoice Form */}
      {showNewInvoiceForm && (
        <section
          ref={formRef}
          className="border-2 border-slate-900 bg-white rounded-xl p-6 space-y-4 shadow-sm"
        >
          <div className="flex items-center justify-between border-b border-slate-200 pb-3">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                {ledgerMode === 'AR'
                  ? `Emitir Nova Factura de Cliente (AR) — ${company.name}`
                  : `Registar Nova Factura de Fornecedor (AP) — ${company.name}`}
              </h3>
              <p className="text-xs text-slate-500">
                O registo da factura gera automaticamente o lançamento contabilístico no Diário Geral.
              </p>
            </div>
          </div>

          <form
            onSubmit={handleCreateNewInvoice}
            className="grid grid-cols-1 md:grid-cols-4 gap-4"
          >
            <div>
              <label
                htmlFor="new-inv-number"
                className="block text-xs font-medium text-slate-700 mb-1"
              >
                Nº da Factura
              </label>
              <input
                id="new-inv-number"
                type="text"
                value={newInvNumber}
                onChange={(e) => setNewInvNumber(e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg"
                required
              />
            </div>

            <div>
              <label
                htmlFor="new-counterparty"
                className="block text-xs font-medium text-slate-700 mb-1"
              >
                {ledgerMode === 'AP' ? 'Nome do Fornecedor' : 'Nome do Cliente / Instituição'}
              </label>
              <input
                id="new-counterparty"
                type="text"
                value={newCounterparty}
                onChange={(e) => setNewCounterparty(e.target.value)}
                placeholder={
                  company.code === 'EDUNOVA'
                    ? ledgerMode === 'AR'
                      ? 'Ex: Colégio Internacional de Maputo'
                      : 'Ex: Vodacom Moçambique — Cloud & Fibra'
                    : ledgerMode === 'AR'
                    ? 'Ex: Corredor Logístico de Maputo, S.A.'
                    : 'Ex: Petromoc — Combustíveis & Frotas'
                }
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                required
              />
            </div>

            <div>
              <label
                htmlFor="new-gl-account"
                className="block text-xs font-medium text-slate-700 mb-1"
              >
                {ledgerMode === 'AP' ? 'Conta de Gasto (PGC)' : 'Conta de Rendimento (PGC)'}
              </label>
              <select
                id="new-gl-account"
                value={newGlCode}
                onChange={(e) => setNewGlCode(e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg bg-white"
              >
                {accounts
                  .filter((a) =>
                    ledgerMode === 'AP'
                      ? a.accountType === 'EXPENSE'
                      : a.accountType === 'REVENUE'
                  )
                  .map((a) => (
                    <option key={a.code} value={a.code}>
                      {a.code} — {a.name}
                    </option>
                  ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="new-cost-center"
                className="block text-xs font-medium text-slate-700 mb-1"
              >
                Centro de Custo ({company.shortName})
              </label>
              <select
                id="new-cost-center"
                value={newCostCenter}
                onChange={(e) => setNewCostCenter(e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg bg-white"
              >
                {costCenters.map((cc) => (
                  <option key={cc.code} value={cc.code}>
                    {cc.code} — {cc.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="new-issue-date"
                className="block text-xs font-medium text-slate-700 mb-1"
              >
                Data de Emissão
              </label>
              <input
                id="new-issue-date"
                type="date"
                value={newIssueDate}
                onChange={(e) => setNewIssueDate(e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label
                htmlFor="new-discount-date"
                className="block text-xs font-medium text-slate-700 mb-1"
              >
                Limite Pronto Pagamento (2%)
              </label>
              <input
                id="new-discount-date"
                type="date"
                value={newDiscountDate}
                onChange={(e) => setNewDiscountDate(e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label
                htmlFor="new-due-date"
                className="block text-xs font-medium text-slate-700 mb-1"
              >
                Data de Vencimento
              </label>
              <input
                id="new-due-date"
                type="date"
                value={newDueDate}
                onChange={(e) => setNewDueDate(e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label
                htmlFor="new-inv-amount"
                className="block text-xs font-semibold text-slate-900 mb-1"
              >
                Valor da Factura (MZN)
              </label>
              <div className="flex items-center gap-2">
                <input
                  id="new-inv-amount"
                  type="text"
                  value={newAmount}
                  onChange={(e) => setNewAmount(e.target.value)}
                  placeholder="Ex: 125000.00"
                  className="w-full px-3 py-2 text-xs font-mono font-semibold border-2 border-slate-900 rounded-lg"
                  required
                />
                <button
                  type="submit"
                  disabled={busy}
                  className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg whitespace-nowrap shrink-0"
                >
                  {busy ? 'A guardar...' : 'Guardar Factura'}
                </button>
              </div>
            </div>
          </form>
        </section>
      )}

      {/* Main 2-Column Split: Invoice Schedule & Interactive Settlement Calculator */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-7 overflow-x-auto border border-slate-200 rounded-xl bg-white">
          {activeList.length === 0 ? (
            <div className="p-10 text-center space-y-3">
              <div className="w-10 h-10 rounded-full bg-slate-100 text-slate-700 flex items-center justify-center mx-auto">
                <FileText className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <h3 className="text-sm font-semibold text-slate-900">
                  Nenhuma factura de {ledgerMode === 'AR' ? 'cliente (AR)' : 'fornecedor (AP)'} registada em {company.shortName}
                </h3>
                <p className="text-xs text-slate-500 max-w-md mx-auto">
                  Preencha o formulário acima para emitir a primeira factura e contabilizar automaticamente no Diário Geral.
                </p>
              </div>
              {!showNewInvoiceForm && (
                <div className="pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setShowNewInvoiceForm(true);
                      setTimeout(() => {
                        formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                      }, 50);
                    }}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    {ledgerMode === 'AR'
                      ? 'Emitir Primeira Factura de Cliente'
                      : 'Registar Primeira Factura de Fornecedor'}
                  </button>
                </div>
              )}
            </div>
          ) : (
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/80 text-[11px] font-semibold text-slate-600">
                  <th className="py-3 px-4">Nº Factura</th>
                  <th className="py-3 px-4">
                    {ledgerMode === 'AP' ? 'Fornecedor' : 'Cliente'} & Condições
                  </th>
                  <th className="py-3 px-4 text-right">Valor Facturado (MZN)</th>
                  <th className="py-3 px-4 text-right">Saldo em Aberto (MZN)</th>
                  <th className="py-3 px-4">Estado</th>
                  <th className="py-3 px-4 text-right">Acção</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-xs">
                {activeList.map((inv) => {
                  const counterparty =
                    ledgerMode === 'AP'
                      ? (inv as PayableInvoiceItem).vendorName
                      : (inv as ReceivableInvoiceItem).customerName;
                  const settled =
                    ledgerMode === 'AP'
                      ? (inv as PayableInvoiceItem).paidAmount
                      : (inv as ReceivableInvoiceItem).receivedAmount;
                  const openBal = subtractMoney(inv.originalAmount, settled);
                  const isSelected = selectedInvoice?.id === inv.id;

                  return (
                    <tr
                      key={inv.id}
                      className={`transition-colors ${
                        isSelected ? 'bg-slate-100/90' : 'hover:bg-slate-50/60'
                      }`}
                    >
                      <td className="py-3 px-4 font-mono font-semibold text-slate-900">
                        {inv.invoiceNumber}
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-medium text-slate-900">{counterparty}</div>
                        <div className="text-[11px] text-slate-500 mt-0.5">
                          Vencimento: {inv.dueDate} · Pronto Pag ({Number(inv.earlyDiscountRate) * 100}%):{' '}
                          {inv.earlyDiscountDate || 'N/A'}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700">
                        {formatCurrencyDisplay(inv.originalAmount, 'MZN')}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-slate-900">
                        {formatCurrencyDisplay(openBal, 'MZN')}
                      </td>
                      <td className="py-3 px-4">
                        <span
                          className={`font-semibold text-[11px] ${
                            inv.status === 'PAID'
                              ? 'text-emerald-700'
                              : inv.status === 'PARTIAL'
                              ? 'text-amber-700'
                              : 'text-slate-800'
                          }`}
                        >
                          {inv.status}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleSelectInvoice(inv, ledgerMode)}
                            className="px-2.5 py-1 text-xs font-medium text-slate-900 bg-white border border-slate-300 hover:bg-slate-50 rounded-md whitespace-nowrap shrink-0"
                          >
                            {inv.status === 'PAID' ? 'Ver' : 'Liquidar'}
                          </button>
                          <button
                            type="button"
                            data-testid={`download-invoice-pdf-${inv.id}`}
                            onClick={() => {
                              const pdfBytes = buildInvoicePdfBytes(
                                company,
                                inv,
                                ledgerMode,
                                new Date().toISOString().slice(0, 10)
                              );
                              triggerFileDownload(
                                pdfBytes,
                                `${inv.invoiceNumber}_${company.code}_NUIT_${company.nuit}.pdf`,
                                'application/pdf'
                              );
                            }}
                            className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md whitespace-nowrap shrink-0"
                          >
                            <Download className="w-3 h-3" />
                            PDF
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={async () => {
                              setFeedback(null);
                              setBusy(true);
                              try {
                                await onDeleteInvoice(ledgerMode, inv.id);
                                setFeedback({
                                  type: 'success',
                                  message: `Factura ${inv.invoiceNumber} eliminada com sucesso.`,
                                });
                              } catch (err: any) {
                                setFeedback({
                                  type: 'error',
                                  message: err.message || 'Não foi possível eliminar a factura.',
                                });
                              } finally {
                                setBusy(false);
                              }
                            }}
                            className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-red-700 bg-white border border-red-200 hover:bg-red-50 rounded-md whitespace-nowrap shrink-0"
                          >
                            <Trash2 className="w-3 h-3" />
                            Eliminar
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>

        {/* Interactive Settlement & Penalty/Discount Calculator */}
        <div className="lg:col-span-5 border border-slate-200 rounded-xl bg-white p-5 space-y-5">
          <div className="flex items-center justify-between border-b border-slate-200 pb-3.5">
            <div className="flex items-center gap-2">
              <Calculator className="w-4 h-4 text-slate-700" />
              <h3 className="text-sm font-semibold text-slate-900">
                Liquidação de Factura ({company.shortName})
              </h3>
            </div>
            {selectedInvoice && (
              <span className="font-mono text-xs font-semibold text-slate-700">
                {selectedInvoice.invoiceNumber}
              </span>
            )}
          </div>

          {selectedInvoice ? (
            <form onSubmit={handleExecuteSettlement} className="space-y-4">
              <div className="text-xs text-slate-600 space-y-1">
                <div>
                  Entidade:{' '}
                  <strong className="text-slate-900">
                    {ledgerMode === 'AP'
                      ? (selectedInvoice as PayableInvoiceItem).vendorName
                      : (selectedInvoice as ReceivableInvoiceItem).customerName}
                  </strong>
                </div>
                <div>
                  Emissão: <span className="font-mono">{selectedInvoice.issueDate}</span> · Desconto até:{' '}
                  <span className="font-mono">
                    {selectedInvoice.earlyDiscountDate || 'N/A'}
                  </span>{' '}
                  · Vencimento: <span className="font-mono">{selectedInvoice.dueDate}</span>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="settlement-date-input"
                    className="block text-xs font-medium text-slate-700 mb-1"
                  >
                    Data de Pagamento / Recebimento
                  </label>
                  <input
                    id="settlement-date-input"
                    type="date"
                    value={paymentDate}
                    onChange={(e) => setPaymentDate(e.target.value)}
                    className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg"
                  />
                </div>

                <div>
                  <label
                    htmlFor="settlement-principal-input"
                    className="block text-xs font-medium text-slate-700 mb-1"
                  >
                    Capital a Liquidar (MZN)
                  </label>
                  <input
                    id="settlement-principal-input"
                    type="text"
                    value={settlementAmount}
                    onChange={(e) => setSettlementAmount(e.target.value)}
                    className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="settlement-bank-gl"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  Conta Bancária ({company.shortName})
                </label>
                <select
                  id="settlement-bank-gl"
                  value={bankGlAccountCode}
                  onChange={(e) => setBankGlAccountCode(e.target.value)}
                  className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg bg-white"
                >
                  <option value="1010">
                    1010 — Millennium bim — {company.shortName} (MZN)
                  </option>
                  <option value="1020">
                    1020 — Standard Bank Moçambique — {company.shortName} (MZN)
                  </option>
                </select>
              </div>

              {liveSettlementPreview && 'netCashAmount' in liveSettlementPreview ? (
                <div className="border border-slate-200 rounded-lg p-3.5 bg-slate-50/70 space-y-2.5 text-xs">
                  <div className="flex justify-between">
                    <span className="text-slate-600">Capital Liquidado:</span>
                    <span className="font-mono font-semibold text-slate-900">
                      {formatCurrencyDisplay(liveSettlementPreview.principalSettled, 'MZN')}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-600">
                      Desconto Pronto Pagamento ({liveSettlementPreview.daysEarly}d):
                    </span>
                    <span className="font-mono text-emerald-700">
                      -{formatCurrencyDisplay(liveSettlementPreview.discountAmount, 'MZN')}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-600">
                      Multa & Juros de Mora ({liveSettlementPreview.daysOverdue}d):
                    </span>
                    <span className="font-mono text-amber-700">
                      +{formatCurrencyDisplay(liveSettlementPreview.totalLateCharge, 'MZN')}
                    </span>
                  </div>
                  <div className="flex justify-between pt-2 border-t border-slate-200 font-semibold text-slate-900">
                    <span>Valor Líquido Bancário:</span>
                    <span className="font-mono">
                      {formatCurrencyDisplay(liveSettlementPreview.netCashAmount, 'MZN')}
                    </span>
                  </div>
                </div>
              ) : (
                <div className="p-3 border border-amber-200 bg-amber-50 text-amber-900 rounded-lg text-xs">
                  {liveSettlementPreview?.error}
                </div>
              )}

              <button
                type="submit"
                disabled={
                  busy ||
                  selectedInvoice.status === 'PAID' ||
                  !liveSettlementPreview ||
                  'error' in liveSettlementPreview
                }
                className="w-full py-2.5 px-4 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-40 rounded-lg transition-colors whitespace-nowrap"
              >
                {selectedInvoice.status === 'PAID'
                  ? 'Factura Totalmente Liquidada'
                  : busy
                  ? 'A processar liquidação...'
                  : `Confirmar Liquidação (${ledgerMode})`}
              </button>
            </form>
          ) : (
            <div className="py-6 text-center text-xs text-slate-500">
              Seleccione ou registe uma factura para calcular descontos, juros de mora e efectuar a liquidação bancária.
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
