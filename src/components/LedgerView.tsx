import React, { useState, useMemo, useEffect, useRef } from 'react';
import {
  AccountItem,
  CompanyProfile,
  CostCenterItem,
  AccountingPeriodItem,
  JournalEntryItem,
  formatCurrencyDisplay,
} from '../types/erp.ts';
import {
  addMoney,
  validateAndNormalizeJournalEntry,
  ProposedJournalLine,
} from '../lib/financial-engine.ts';
import {
  buildTrialBalanceCsv,
  buildTrialBalancePdfBytes,
  triggerFileDownload,
} from '../lib/report-exporter.ts';
import {
  Plus,
  RotateCcw,
  CheckCircle2,
  AlertTriangle,
  Scale,
  Lock,
  FileSpreadsheet,
  FileDown,
  Trash2,
} from 'lucide-react';

interface LedgerViewProps {
  company: CompanyProfile;
  accounts: AccountItem[];
  costCenters: CostCenterItem[];
  periods: AccountingPeriodItem[];
  journalEntries: JournalEntryItem[];
  showComposer: boolean;
  setShowComposer: (v: boolean) => void;
  onPostJournalEntry: (payload: {
    idempotencyKey: string;
    postingDate: string;
    periodCode: string;
    description: string;
    referenceDoc: string;
    transactionCurrency: string;
    exchangeRate: string;
    lines: ProposedJournalLine[];
  }) => Promise<void>;
  onCreateAccount: (payload: {
    code: string;
    name: string;
    accountType: 'ASSET' | 'LIABILITY' | 'EQUITY' | 'REVENUE' | 'EXPENSE';
    cashFlowCategory: string;
  }) => Promise<void>;
  onReverseEntry: (entryId: number, reason: string, periodCode: string) => Promise<void>;
  onDeleteEntry: (entryId: number) => Promise<void>;
}

export const LedgerView: React.FC<LedgerViewProps> = ({
  company,
  accounts,
  costCenters,
  periods,
  journalEntries,
  showComposer,
  setShowComposer,
  onPostJournalEntry,
  onCreateAccount,
  onReverseEntry,
  onDeleteEntry,
}) => {
  const composerRef = useRef<HTMLElement | null>(null);
  const defaultCostCenter = costCenters[0]?.code || '';

  const [accountTypeFilter, setAccountTypeFilter] = useState<string>('ALL');
  const [postingDate, setPostingDate] = useState('2026-11-03');
  const [periodCode, setPeriodCode] = useState('2026-11');
  const [description, setDescription] = useState('');
  const [quickAmount, setQuickAmount] = useState('');
  const [referenceDoc, setReferenceDoc] = useState(
    company.code === 'EDUNOVA' ? 'DOC-ED-001' : 'DOC-PW-001'
  );
  const [transactionCurrency, setTransactionCurrency] = useState('MZN');
  const [exchangeRate, setExchangeRate] = useState('1.00000000');
  const [idempotencyKey, setIdempotencyKey] = useState(() => `idem-je-${Date.now()}`);
  const [lines, setLines] = useState<ProposedJournalLine[]>([
    {
      accountCode: '1010',
      costCenterCode: defaultCostCenter,
      description: '',
      debitTx: '',
      creditTx: '0.0000',
    },
    {
      accountCode: '4010',
      costCenterCode: defaultCostCenter,
      description: '',
      debitTx: '0.0000',
      creditTx: '',
    },
  ]);

  const [showNewAccountModal, setShowNewAccountModal] = useState(false);
  const [newAccCode, setNewAccCode] = useState('');
  const [newAccName, setNewAccName] = useState('');
  const [newAccType, setNewAccType] = useState<
    'ASSET' | 'LIABILITY' | 'EQUITY' | 'REVENUE' | 'EXPENSE'
  >('REVENUE');
  const [newAccCashFlow, setNewAccCashFlow] = useState('OPERATING');

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [reversingId, setReversingId] = useState<number | null>(null);
  const [deletingId, setDeletingId] = useState<number | null>(null);

  // Only reset company-specific defaults when switching between Primeway and Edunova
  useEffect(() => {
    const cc = costCenters[0]?.code || '';
    const nextNum = String(journalEntries.length + 1).padStart(3, '0');
    setReferenceDoc(company.code === 'EDUNOVA' ? `DOC-ED-${nextNum}` : `DOC-PW-${nextNum}`);
    setLines((prev) =>
      prev.map((l) => ({
        ...l,
        costCenterCode: cc,
      }))
    );
  }, [company.code]);

  // Smooth scroll when composer opens
  useEffect(() => {
    if (showComposer && composerRef.current) {
      composerRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, [showComposer]);

  const liveValidation = useMemo(() => {
    try {
      return validateAndNormalizeJournalEntry(lines, exchangeRate);
    } catch (e: any) {
      return {
        valid: false,
        error: e.message || 'Formato de valor inválido',
        totalDebitTx: '0.0000',
        totalCreditTx: '0.0000',
        totalDebitBase: '0.0000',
        totalCreditBase: '0.0000',
        exchangeRate,
        lines: [],
      };
    }
  }, [lines, exchangeRate]);

  const trialBalanceSummary = useMemo(() => {
    let totalDebits = '0.0000';
    let totalCredits = '0.0000';
    for (const acc of accounts) {
      totalDebits = addMoney(totalDebits, acc.debitTotal);
      totalCredits = addMoney(totalCredits, acc.creditTotal);
    }
    return {
      totalDebits,
      totalCredits,
      isBalanced: totalDebits === totalCredits,
    };
  }, [accounts]);

  const filteredAccounts = useMemo(() => {
    if (accountTypeFilter === 'ALL') return accounts;
    return accounts.filter((a) => a.accountType === accountTypeFilter);
  }, [accounts, accountTypeFilter]);

  const handleQuickAmountChange = (val: string) => {
    setQuickAmount(val);
    setLines((prev) => {
      if (prev.length < 2) return prev;
      const copy = [...prev];
      copy[0] = { ...copy[0], debitTx: val, creditTx: '0.0000' };
      copy[1] = { ...copy[1], debitTx: '0.0000', creditTx: val };
      return copy;
    });
  };

  const handleLineChange = (
    idx: number,
    field: keyof ProposedJournalLine,
    value: string
  ) => {
    setLines((prev) => {
      const copy = [...prev];
      const updated = { ...copy[idx], [field]: value };
      if (field === 'debitTx' && value.trim() !== '' && value.trim() !== '0' && value.trim() !== '0.0000') {
        updated.creditTx = '0.0000';
        // When there are 2 lines and user types Debit on Line 1, automatically sync Line 2 Credit
        if (copy.length === 2 && idx === 0) {
          copy[1] = { ...copy[1], debitTx: '0.0000', creditTx: value };
          setQuickAmount(value);
        }
      } else if (field === 'creditTx' && value.trim() !== '' && value.trim() !== '0' && value.trim() !== '0.0000') {
        updated.debitTx = '0.0000';
        if (copy.length === 2 && idx === 0) {
          copy[1] = { ...copy[1], debitTx: value, creditTx: '0.0000' };
          setQuickAmount(value);
        }
      }
      copy[idx] = updated;
      return copy;
    });
  };

  const handleAutoBalanceLastLine = () => {
    if (lines.length < 2) return;
    let debitBeforeLast = '0.0000';
    let creditBeforeLast = '0.0000';
    for (let i = 0; i < lines.length - 1; i++) {
      try {
        debitBeforeLast = addMoney(debitBeforeLast, lines[i].debitTx || '0.0000');
        creditBeforeLast = addMoney(creditBeforeLast, lines[i].creditTx || '0.0000');
      } catch {
        // ignore invalid intermediate input
      }
    }
    const diff = Number(debitBeforeLast) - Number(creditBeforeLast);
    setLines((prev) => {
      const copy = [...prev];
      const lastIdx = copy.length - 1;
      if (diff > 0) {
        copy[lastIdx] = {
          ...copy[lastIdx],
          debitTx: '0.0000',
          creditTx: diff.toFixed(4),
        };
      } else if (diff < 0) {
        copy[lastIdx] = {
          ...copy[lastIdx],
          debitTx: Math.abs(diff).toFixed(4),
          creditTx: '0.0000',
        };
      }
      return copy;
    });
  };

  const handleSubmitEntry = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    if (!liveValidation.valid) {
      setErrorMsg(
        liveValidation.error ||
          'Indique um valor maior que zero e verifique se o Débito iguala o Crédito.'
      );
      return;
    }

    const finalDescription =
      description.trim() ||
      lines[0]?.description?.trim() ||
      `Lançamento Contabilístico — ${company.shortName}`;

    setSubmitting(true);
    try {
      await onPostJournalEntry({
        idempotencyKey: `idem-je-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        postingDate,
        periodCode: postingDate.length >= 7 ? postingDate.slice(0, 7) : periodCode,
        description: finalDescription,
        referenceDoc: referenceDoc.trim() || `DOC-${company.code === 'EDUNOVA' ? 'ED' : 'PW'}-${Date.now().toString().slice(-4)}`,
        transactionCurrency,
        exchangeRate,
        lines,
      });
      setSuccessMsg(`Lançamento registado com sucesso no Diário Geral (${company.name}).`);
      setDescription('');
      setQuickAmount('');
      const nextNum = String(journalEntries.length + 2).padStart(3, '0');
      setReferenceDoc(company.code === 'EDUNOVA' ? `DOC-ED-${nextNum}` : `DOC-PW-${nextNum}`);
      setIdempotencyKey(`idem-je-${Date.now()}`);
      setLines([
        {
          accountCode: '1010',
          costCenterCode: defaultCostCenter,
          description: `Movimento Tesouraria — ${company.shortName}`,
          debitTx: '',
          creditTx: '0.0000',
        },
        {
          accountCode: '4010',
          costCenterCode: defaultCostCenter,
          description: `Operação Comercial — ${company.shortName}`,
          debitTx: '0.0000',
          creditTx: '',
        },
      ]);
    } catch (err: any) {
      setErrorMsg(err.message || 'Falha ao registar o lançamento.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCreateNewAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);
    setSubmitting(true);
    try {
      await onCreateAccount({
        code: newAccCode,
        name: newAccName,
        accountType: newAccType,
        cashFlowCategory: newAccCashFlow,
      });
      setSuccessMsg(`Conta PGC ${newAccCode} (${newAccName}) criada para ${company.name}.`);
      setNewAccCode('');
      setNewAccName('');
      setShowNewAccountModal(false);
    } catch (err: any) {
      setErrorMsg(err.message || 'Não foi possível criar a conta.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleTriggerReversal = async (entry: JournalEntryItem) => {
    setErrorMsg(null);
    setSuccessMsg(null);
    setReversingId(entry.id);
    try {
      await onReverseEntry(
        entry.id,
        `Estorno Contabilístico (Counter-Entry) — ${entry.entryNumber}`,
        entry.periodCode || '2026-11'
      );
      setSuccessMsg(
        `Estorno registado para ${entry.entryNumber}. Lançamento original marcado como estornado.`
      );
    } catch (err: any) {
      setErrorMsg(err.message || 'Não foi possível estornar o lançamento.');
    } finally {
      setReversingId(null);
    }
  };

  return (
    <div className="space-y-8">
      {errorMsg && (
        <div
          role="alert"
          className="flex items-center justify-between gap-4 px-4 py-3 border border-red-200 bg-red-50 text-red-900 rounded-lg text-sm"
        >
          <div className="flex items-center gap-2.5">
            <AlertTriangle className="w-4 h-4 text-red-600 shrink-0" />
            <span>{errorMsg}</span>
          </div>
          <button
            type="button"
            onClick={() => setErrorMsg(null)}
            className="text-xs font-medium underline hover:text-red-700 whitespace-nowrap shrink-0"
          >
            Fechar
          </button>
        </div>
      )}

      {successMsg && (
        <div
          role="status"
          className="flex items-center justify-between gap-4 px-4 py-3 border border-emerald-200 bg-emerald-50 text-emerald-900 rounded-lg text-sm"
        >
          <div className="flex items-center gap-2.5">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>{successMsg}</span>
          </div>
          <button
            type="button"
            onClick={() => setSuccessMsg(null)}
            className="text-xs font-medium underline hover:text-emerald-700 whitespace-nowrap shrink-0"
          >
            Fechar
          </button>
        </div>
      )}

      {/* Collapsible Double-Entry Journal Entry Composer */}
      {showComposer && (
        <section
          ref={composerRef}
          aria-label="New Double-Entry Journal Entry Composer"
          className="border-2 border-slate-900 bg-white rounded-xl p-6 space-y-6 shadow-sm"
        >
          <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-200">
            <div>
              <h2 className="text-lg font-semibold text-slate-900">
                Novo Lançamento no Diário Geral — {company.name}
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Insira o valor e seleccione a conta a debitar e a conta a creditar (PGC-NIRF · MZN)
              </p>
            </div>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={handleAutoBalanceLastLine}
                className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                Auto-Balancear Última Linha
              </button>
              <button
                type="button"
                onClick={() => setShowComposer(false)}
                className="px-3 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
              >
                Fechar
              </button>
            </div>
          </div>

          <form onSubmit={handleSubmitEntry} className="space-y-5">
            <div className="grid grid-cols-1 md:grid-cols-3 lg:grid-cols-5 gap-4">
              <div>
                <label
                  htmlFor="je-posting-date"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  Data de Lançamento
                </label>
                <input
                  id="je-posting-date"
                  type="date"
                  value={postingDate}
                  onChange={(e) => {
                    setPostingDate(e.target.value);
                    if (e.target.value.length >= 7) {
                      setPeriodCode(e.target.value.slice(0, 7));
                    }
                  }}
                  className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900"
                />
              </div>

              <div>
                <label
                  htmlFor="je-quick-amount"
                  className="block text-xs font-semibold text-slate-900 mb-1"
                >
                  Valor do Lançamento ({transactionCurrency})
                </label>
                <input
                  id="je-quick-amount"
                  type="text"
                  value={quickAmount}
                  onChange={(e) => handleQuickAmountChange(e.target.value)}
                  placeholder="Ex: 50000.00"
                  className="w-full px-3 py-2 text-xs font-mono font-semibold border-2 border-slate-900 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900"
                />
              </div>

              <div>
                <label
                  htmlFor="je-reference-doc"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  Nº Documento / Referência
                </label>
                <input
                  id="je-reference-doc"
                  type="text"
                  value={referenceDoc}
                  onChange={(e) => setReferenceDoc(e.target.value)}
                  placeholder="DOC-2026-001"
                  className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900"
                />
              </div>

              <div>
                <label
                  htmlFor="je-currency"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  Moeda da Transacção
                </label>
                <select
                  id="je-currency"
                  value={transactionCurrency}
                  onChange={(e) => {
                    const curr = e.target.value;
                    setTransactionCurrency(curr);
                    if (curr === 'MZN') setExchangeRate('1.00000000');
                    if (curr === 'USD') setExchangeRate('63.85000000');
                    if (curr === 'ZAR') setExchangeRate('3.52000000');
                    if (curr === 'EUR') setExchangeRate('69.10000000');
                  }}
                  className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900 bg-white"
                >
                  <option value="MZN">MZN — Metical Moçambicano</option>
                  <option value="USD">USD — US Dollar (63.85 MZN)</option>
                  <option value="ZAR">ZAR — South African Rand (3.52 MZN)</option>
                  <option value="EUR">EUR — Euro (69.10 MZN)</option>
                </select>
              </div>

              <div>
                <label
                  htmlFor="je-fx-rate"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  Taxa de Câmbio (para MZN)
                </label>
                <input
                  id="je-fx-rate"
                  type="text"
                  value={exchangeRate}
                  onChange={(e) => setExchangeRate(e.target.value)}
                  className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="je-description"
                className="block text-xs font-medium text-slate-700 mb-1"
              >
                Descrição / Histórico do Lançamento
              </label>
              <input
                id="je-description"
                type="text"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder={
                  company.code === 'EDUNOVA'
                    ? 'Ex: Subscrição Anual Sistema Escolar — Colégio Internacional de Maputo'
                    : 'Ex: Transporte Rodoviário de Carga — Corredor Logístico Maputo-Beira'
                }
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900"
              />
            </div>

            <div className="overflow-x-auto border border-slate-200 rounded-lg">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                    <th className="py-2.5 px-3">#</th>
                    <th className="py-2.5 px-3">Conta (PGC-NIRF)</th>
                    <th className="py-2.5 px-3">Centro de Custo</th>
                    <th className="py-2.5 px-3">Descrição da Linha</th>
                    <th className="py-2.5 px-3 text-right">
                      Débito ({transactionCurrency})
                    </th>
                    <th className="py-2.5 px-3 text-right">
                      Crédito ({transactionCurrency})
                    </th>
                    <th className="py-2.5 px-3 text-right">Acções</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-xs">
                  {lines.map((line, idx) => (
                    <tr key={idx}>
                      <td className="py-2 px-3 font-mono text-slate-500">{idx + 1}</td>
                      <td className="py-2 px-3">
                        <select
                          aria-label={`Line ${idx + 1} GL Account`}
                          value={line.accountCode}
                          onChange={(e) =>
                            handleLineChange(idx, 'accountCode', e.target.value)
                          }
                          className="w-full px-2 py-1.5 text-xs font-mono border border-slate-300 rounded bg-white"
                        >
                          {accounts.map((acc) => (
                            <option key={acc.code} value={acc.code}>
                              {acc.code} — {acc.name} ({acc.accountType})
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="py-2 px-3">
                        <select
                          aria-label={`Line ${idx + 1} Cost Center`}
                          value={line.costCenterCode || ''}
                          onChange={(e) =>
                            handleLineChange(idx, 'costCenterCode', e.target.value)
                          }
                          className="w-full px-2 py-1.5 text-xs font-mono border border-slate-300 rounded bg-white"
                        >
                          <option value="">Sem Centro de Custo</option>
                          {costCenters.map((cc) => (
                            <option key={cc.code} value={cc.code}>
                              {cc.code} — {cc.name}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="py-2 px-3">
                        <input
                          aria-label={`Line ${idx + 1} Memo`}
                          type="text"
                          value={line.description}
                          onChange={(e) =>
                            handleLineChange(idx, 'description', e.target.value)
                          }
                          className="w-full px-2 py-1.5 text-xs border border-slate-300 rounded"
                        />
                      </td>
                      <td className="py-2 px-3 text-right">
                        <input
                          aria-label={`Line ${idx + 1} Debit`}
                          type="text"
                          placeholder="0.00"
                          value={line.debitTx}
                          onChange={(e) =>
                            handleLineChange(idx, 'debitTx', e.target.value)
                          }
                          className="w-32 px-2 py-1.5 text-xs font-mono text-right border border-slate-300 rounded"
                        />
                      </td>
                      <td className="py-2 px-3 text-right">
                        <input
                          aria-label={`Line ${idx + 1} Credit`}
                          type="text"
                          placeholder="0.00"
                          value={line.creditTx}
                          onChange={(e) =>
                            handleLineChange(idx, 'creditTx', e.target.value)
                          }
                          className="w-32 px-2 py-1.5 text-xs font-mono text-right border border-slate-300 rounded"
                        />
                      </td>
                      <td className="py-2 px-3 text-right">
                        {lines.length > 2 && (
                          <button
                            type="button"
                            onClick={() =>
                              setLines((prev) => prev.filter((_, i) => i !== idx))
                            }
                            className="text-xs text-red-600 hover:underline"
                          >
                            Remover
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-4 pt-2">
              <div className="flex flex-wrap items-center gap-4">
                <button
                  type="button"
                  onClick={() =>
                    setLines((prev) => [
                      ...prev,
                      {
                        accountCode: '5100',
                        costCenterCode: defaultCostCenter,
                        description: `Linha Adicional ${prev.length + 1}`,
                        debitTx: '0.0000',
                        creditTx: '0.0000',
                      },
                    ])
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Adicionar Linha
                </button>

                <div className="text-xs font-mono text-slate-600">
                  <span>
                    Total Débito ({transactionCurrency}):{' '}
                    <strong>{liveValidation.totalDebitTx}</strong>
                  </span>
                  <span className="mx-2">·</span>
                  <span>
                    Total Crédito ({transactionCurrency}):{' '}
                    <strong>{liveValidation.totalCreditTx}</strong>
                  </span>
                  <span className="mx-2">·</span>
                  <span>
                    Base MZN:{' '}
                    <strong>
                      {formatCurrencyDisplay(liveValidation.totalDebitBase, 'MZN')}
                    </strong>
                  </span>
                  <span className="mx-2">·</span>
                  {liveValidation.valid ? (
                    <span className="text-emerald-700 font-semibold">
                      Pronto a Registar (Balanceado)
                    </span>
                  ) : (
                    <span className="text-amber-700 font-semibold">
                      Insira o valor do lançamento acima
                    </span>
                  )}
                </div>
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="px-5 py-2.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                {submitting ? 'A registar...' : 'Confirmar Lançamento'}
              </button>
            </div>
          </form>
        </section>
      )}

      {/* Section 1: Chart of Accounts & Live Trial Balance */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">
              Plano Geral de Contabilidade (PGC-NIRF) & Balancete — {company.shortName}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Débito Acumulado:{' '}
              <span className="font-mono font-semibold text-slate-800">
                {formatCurrencyDisplay(trialBalanceSummary.totalDebits, 'MZN')}
              </span>{' '}
              · Crédito Acumulado:{' '}
              <span className="font-mono font-semibold text-slate-800">
                {formatCurrencyDisplay(trialBalanceSummary.totalCredits, 'MZN')}
              </span>{' '}
              · Estado do Balancete:{' '}
              <span className="font-semibold text-emerald-700">
                {trialBalanceSummary.isBalanced ? 'Balanceado' : 'Desbalanceado'}
              </span>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
              {['ALL', 'ASSET', 'LIABILITY', 'EQUITY', 'REVENUE', 'EXPENSE'].map((type) => (
                <button
                  key={type}
                  type="button"
                  onClick={() => setAccountTypeFilter(type)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    accountTypeFilter === type
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {type === 'ALL' ? 'Todas as Contas' : type}
                </button>
              ))}
            </div>

            <button
              type="button"
              data-testid="ledger-export-balancete-pdf-btn"
              onClick={() => {
                const emissionDate = new Date().toISOString().slice(0, 10);
                const slug =
                  company.code === 'EDUNOVA' ? 'Edunova_Mocambique' : 'Primeway_Logistica';
                const pdfBytes = buildTrialBalancePdfBytes(company, accounts, emissionDate);
                const filename = `Balancete_${slug}_NUIT_${company.nuit}_${emissionDate}.pdf`;
                triggerFileDownload(pdfBytes, filename, 'application/pdf');
                setSuccessMsg(
                  `Balancete Geral exportado em PDF (${filename}) — ${company.name} · NUIT: ${company.nuit}.`
                );
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <FileDown className="w-3.5 h-3.5" />
              Exportar PDF
            </button>

            <button
              type="button"
              data-testid="ledger-export-balancete-csv-btn"
              onClick={() => {
                const emissionDate = new Date().toISOString().slice(0, 10);
                const slug =
                  company.code === 'EDUNOVA' ? 'Edunova_Mocambique' : 'Primeway_Logistica';
                const csvContent = buildTrialBalanceCsv(company, accounts, emissionDate);
                const filename = `Balancete_${slug}_NUIT_${company.nuit}_${emissionDate}.csv`;
                triggerFileDownload(csvContent, filename, 'text/csv;charset=utf-8;');
                setSuccessMsg(
                  `Balancete Geral exportado em CSV (${filename}) — ${company.name} · NUIT: ${company.nuit}.`
                );
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              Exportar CSV
            </button>

            <button
              type="button"
              onClick={() => setShowNewAccountModal(!showNewAccountModal)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              {showNewAccountModal ? 'Fechar' : 'Nova Conta PGC'}
            </button>
          </div>
        </div>

        {showNewAccountModal && (
          <form
            onSubmit={handleCreateNewAccount}
            className="border border-slate-200 rounded-xl bg-white p-5 grid grid-cols-1 md:grid-cols-5 gap-4 items-end"
          >
            <div>
              <label
                htmlFor="new-acc-code"
                className="block text-xs font-medium text-slate-700 mb-1"
              >
                Código da Conta
              </label>
              <input
                id="new-acc-code"
                type="text"
                value={newAccCode}
                onChange={(e) => setNewAccCode(e.target.value)}
                placeholder="Ex: 4030"
                className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg"
                required
              />
            </div>
            <div className="md:col-span-2">
              <label
                htmlFor="new-acc-name"
                className="block text-xs font-medium text-slate-700 mb-1"
              >
                Designação da Conta ({company.shortName})
              </label>
              <input
                id="new-acc-name"
                type="text"
                value={newAccName}
                onChange={(e) => setNewAccName(e.target.value)}
                placeholder={
                  company.code === 'EDUNOVA'
                    ? 'Ex: Matrículas e Inscrições Escolares'
                    : 'Ex: Fretes Internacionais e Despacho'
                }
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                required
              />
            </div>
            <div>
              <label
                htmlFor="new-acc-type"
                className="block text-xs font-medium text-slate-700 mb-1"
              >
                Classe Contabilística
              </label>
              <select
                id="new-acc-type"
                value={newAccType}
                onChange={(e) => {
                  const val = e.target.value as any;
                  setNewAccType(val);
                  if (val === 'ASSET') setNewAccCashFlow('OPERATING');
                }}
                className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg bg-white"
              >
                <option value="ASSET">ASSET (Activo)</option>
                <option value="LIABILITY">LIABILITY (Passivo)</option>
                <option value="EQUITY">EQUITY (Capital Próprio)</option>
                <option value="REVENUE">REVENUE (Rendimentos)</option>
                <option value="EXPENSE">EXPENSE (Gastos)</option>
              </select>
            </div>
            <div>
              <button
                type="submit"
                disabled={submitting}
                className="w-full py-2 px-4 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg whitespace-nowrap"
              >
                Adicionar Conta
              </button>
            </div>
          </form>
        )}

        <div className="overflow-x-auto border border-slate-200 rounded-xl bg-white">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/80 text-[11px] font-semibold text-slate-600">
                <th className="py-3 px-4">Código</th>
                <th className="py-3 px-4">Designação da Conta (PGC-NIRF)</th>
                <th className="py-3 px-4">Classe & Natureza</th>
                <th className="py-3 px-4">Fluxo de Caixa</th>
                <th className="py-3 px-4 text-right">Total Débito (MZN)</th>
                <th className="py-3 px-4 text-right">Total Crédito (MZN)</th>
                <th className="py-3 px-4 text-right">Saldo Líquido (MZN)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-xs">
              {filteredAccounts.map((acc) => (
                <tr key={acc.code} className="hover:bg-slate-50/70 transition-colors">
                  <td className="py-2.5 px-4 font-mono font-semibold text-slate-900">
                    {acc.code}
                  </td>
                  <td className="py-2.5 px-4 font-medium text-slate-900">{acc.name}</td>
                  <td className="py-2.5 px-4 text-slate-600">
                    <span>{acc.accountType}</span>
                    <span className="mx-1.5 text-slate-400">·</span>
                    <span className="font-mono text-[11px]">{acc.normalBalance}</span>
                  </td>
                  <td className="py-2.5 px-4 text-slate-600 font-mono text-[11px]">
                    {acc.cashFlowCategory}
                  </td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-700">
                    {formatCurrencyDisplay(acc.debitTotal, 'MZN')}
                  </td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-700">
                    {formatCurrencyDisplay(acc.creditTotal, 'MZN')}
                  </td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold text-slate-900">
                    {formatCurrencyDisplay(acc.netBalance, 'MZN')}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Section 2: General Ledger Journal Register */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">
              Diário Geral — Lançamentos Contabilísticos ({company.shortName})
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Os lançamentos registados são permanentes para efeitos de auditoria e conformidade fiscal em Moçambique. Correcções são efectuadas por estorno.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setShowComposer(true);
              setTimeout(() => {
                composerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
              }, 50);
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <Scale className="w-3.5 h-3.5" />
            Novo Lançamento
          </button>
        </div>

        {journalEntries.length === 0 ? (
          <div className="border border-slate-200 rounded-xl bg-white p-10 text-center space-y-3">
            <div className="w-10 h-10 rounded-full bg-slate-100 text-slate-700 flex items-center justify-center mx-auto">
              <FileSpreadsheet className="w-5 h-5" />
            </div>
            <div className="space-y-1">
              <h3 className="text-sm font-semibold text-slate-900">
                Diário Geral sem lançamentos registados ({company.name})
              </h3>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                O livro diário desta empresa encontra-se vazio e pronto para iniciar a contabilidade oficial em Meticais (MZN).
              </p>
            </div>
            <div className="pt-1">
              <button
                type="button"
                onClick={() => {
                  setShowComposer(true);
                  setTimeout(() => {
                    composerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                  }, 50);
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors"
              >
                <Plus className="w-3.5 h-3.5" />
                Registar Primeiro Lançamento
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            {journalEntries.map((entry) => {
              const periodObj = periods.find((p) => p.periodCode === entry.periodCode);
              const isPeriodLocked = periodObj?.status === 'LOCKED';

              return (
                <article
                  key={entry.id}
                  className="border border-slate-200 rounded-xl bg-white overflow-hidden"
                >
                  <div className="flex flex-wrap items-center justify-between gap-4 px-5 py-3.5 bg-slate-50/70 border-b border-slate-200">
                    <div className="space-y-0.5">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="font-mono font-bold text-slate-900">
                          {entry.entryNumber}
                        </span>
                        <span className="text-slate-400">·</span>
                        <span className="font-semibold text-slate-900">
                          {entry.description}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
                        <span>Data: {entry.postingDate}</span>
                        <span>·</span>
                        <span>
                          Período: {entry.periodCode} ({periodObj?.status || 'OPEN'})
                        </span>
                        <span>·</span>
                        <span>Doc: {entry.referenceDoc}</span>
                        <span>·</span>
                        <span className="font-mono">
                          Moeda: {entry.transactionCurrency} (Câmbio: {Number(entry.exchangeRate).toFixed(4)})
                        </span>
                        <span>·</span>
                        <span
                          className={
                            entry.status === 'REVERSED'
                              ? 'text-amber-700 font-semibold'
                              : 'text-emerald-700 font-semibold'
                          }
                        >
                          {entry.status}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-4">
                      <div className="text-right font-mono text-xs">
                        <div className="text-slate-500 text-[11px]">Total (MZN)</div>
                        <div className="font-semibold text-slate-900">
                          {formatCurrencyDisplay(entry.totalDebit, 'MZN')}
                        </div>
                      </div>

                      {entry.status === 'POSTED' && entry.sourceModule !== 'REVERSAL' && (
                        <button
                          type="button"
                          disabled={reversingId === entry.id}
                          onClick={() => handleTriggerReversal(entry)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 rounded-lg transition-colors whitespace-nowrap shrink-0"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          {reversingId === entry.id
                            ? 'A estornar...'
                            : 'Estornar'}
                        </button>
                      )}

                      <button
                        type="button"
                        disabled={deletingId === entry.id}
                        onClick={async () => {
                          setErrorMsg(null);
                          setSuccessMsg(null);
                          setDeletingId(entry.id);
                          try {
                            await onDeleteEntry(entry.id);
                            setSuccessMsg(`Lançamento ${entry.entryNumber} eliminado com sucesso.`);
                          } catch (err: any) {
                            setErrorMsg(err.message || 'Erro ao eliminar o lançamento.');
                          } finally {
                            setDeletingId(null);
                          }
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-red-700 bg-white border border-red-200 hover:bg-red-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        {deletingId === entry.id ? 'A eliminar...' : 'Eliminar'}
                      </button>

                      {isPeriodLocked && (
                        <span className="inline-flex items-center gap-1 text-[11px] text-slate-500 font-medium">
                          <Lock className="w-3 h-3" />
                          Período Fechado
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="border-b border-slate-100 text-[11px] font-medium text-slate-500">
                          <th className="py-2 px-5 w-12">Linha</th>
                          <th className="py-2 px-4">Conta</th>
                          <th className="py-2 px-4">Centro de Custo</th>
                          <th className="py-2 px-4">Descrição</th>
                          <th className="py-2 px-4 text-right">
                            Débito ({entry.transactionCurrency})
                          </th>
                          <th className="py-2 px-4 text-right">
                            Crédito ({entry.transactionCurrency})
                          </th>
                          <th className="py-2 px-5 text-right">Valor Base (MZN)</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 text-xs">
                        {entry.lines.map((line) => (
                          <tr key={line.id} className="hover:bg-slate-50/40">
                            <td className="py-2 px-5 font-mono text-slate-400">
                              {line.lineNumber}
                            </td>
                            <td className="py-2 px-4 font-mono font-medium text-slate-800">
                              {line.accountCode}
                            </td>
                            <td className="py-2 px-4 font-mono text-slate-500">
                              {line.costCenterCode || '—'}
                            </td>
                            <td className="py-2 px-4 text-slate-700">
                              <span>{line.description}</span>
                              {line.reconciled && (
                                <span className="ml-2 text-[11px] text-emerald-700 font-medium">
                                  · Reconciliado
                                </span>
                              )}
                            </td>
                            <td className="py-2 px-4 text-right font-mono tabular-nums text-slate-800">
                              {Number(line.debitTx) > 0
                                ? formatCurrencyDisplay(line.debitTx, entry.transactionCurrency)
                                : '—'}
                            </td>
                            <td className="py-2 px-4 text-right font-mono tabular-nums text-slate-800">
                              {Number(line.creditTx) > 0
                                ? formatCurrencyDisplay(line.creditTx, entry.transactionCurrency)
                                : '—'}
                            </td>
                            <td className="py-2 px-5 text-right font-mono tabular-nums text-slate-600">
                              {Number(line.debitBase) > 0
                                ? `DR ${formatCurrencyDisplay(line.debitBase, 'MZN')}`
                                : `CR ${formatCurrencyDisplay(line.creditBase, 'MZN')}`}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};
