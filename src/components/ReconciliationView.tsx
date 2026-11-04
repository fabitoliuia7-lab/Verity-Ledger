import React, { useState, useEffect } from 'react';
import {
  BankAccountItem,
  BankStatementLineItem,
  CompanyProfile,
  formatCurrencyDisplay,
} from '../types/erp.ts';
import { normalizeNumericInput } from '../lib/financial-engine.ts';
import { Upload, CheckCircle2, AlertTriangle, Link2, Landmark, Plus, Trash2 } from 'lucide-react';

interface ReconciliationViewProps {
  company: CompanyProfile;
  bankAccounts: BankAccountItem[];
  statementLines: BankStatementLineItem[];
  onIngestStatement: (payload: {
    bankAccountId: number;
    format: 'OFX' | 'CSV';
    rawPayload: string;
  }) => Promise<void>;
  onConfirmMatch: (payload: {
    bankStatementLineId: number;
    journalLineId: number;
    confidence: number;
    reason: string;
  }) => Promise<void>;
  onDeleteLine: (lineId: number) => Promise<void>;
}

export const ReconciliationView: React.FC<ReconciliationViewProps> = ({
  company,
  bankAccounts,
  statementLines,
  onIngestStatement,
  onConfirmMatch,
  onDeleteLine,
}) => {
  const [selectedBankId, setSelectedBankId] = useState<number>(
    bankAccounts[0]?.id || 1
  );
  const [format, setFormat] = useState<'OFX' | 'CSV'>('CSV');
  const [rawPayload, setRawPayload] = useState<string>('');
  const [showIngestDrawer, setShowIngestDrawer] = useState(false);
  const [showManualForm, setShowManualForm] = useState(false);

  // Manual bank movement fields
  const [manualDate, setManualDate] = useState('2026-11-03');
  const [manualType, setManualType] = useState<'INFLOW' | 'OUTFLOW'>('INFLOW');
  const [manualDesc, setManualDesc] = useState('');
  const [manualRef, setManualRef] = useState('');
  const [manualAmount, setManualAmount] = useState('');

  const [busyId, setBusyId] = useState<number | null>(null);
  const [ingesting, setIngesting] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  useEffect(() => {
    if (bankAccounts[0]) {
      setSelectedBankId(bankAccounts[0].id);
    }
    setRawPayload('');
  }, [company.code, format]);

  const handleIngest = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    setIngesting(true);
    try {
      await onIngestStatement({
        bankAccountId: selectedBankId,
        format,
        rawPayload,
      });
      setFeedback({
        type: 'success',
        message: `Extracto bancário (${format}) importado para ${company.name}.`,
      });
      setShowIngestDrawer(false);
    } catch (err: any) {
      setFeedback({
        type: 'error',
        message: err.message || 'Falha ao importar o extracto bancário.',
      });
    } finally {
      setIngesting(false);
    }
  };

  const handleAddManualStatementLine = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    const parsed = Number(normalizeNumericInput(manualAmount));
    if (!manualDesc.trim() || Number.isNaN(parsed) || parsed <= 0) {
      setFeedback({
        type: 'error',
        message: 'Preencha a descrição do movimento bancário e um valor válido em MZN.',
      });
      return;
    }

    const signedAmount =
      manualType === 'OUTFLOW' ? (-Math.abs(parsed)).toFixed(4) : Math.abs(parsed).toFixed(4);
    const prefix = company.code === 'EDUNOVA' ? 'ED' : 'PW';
    const fitId = `MOV-${prefix}-${Date.now().toString().slice(-6)}`;
    const csvLine = `external_fit_id,transaction_date,description,reference_code,amount\n${fitId},${manualDate},${manualDesc.trim().replace(/,/g, ' ')},${manualRef.trim() || fitId},${signedAmount}`;

    setIngesting(true);
    try {
      await onIngestStatement({
        bankAccountId: selectedBankId,
        format: 'CSV',
        rawPayload: csvLine,
      });
      setFeedback({
        type: 'success',
        message: `Movimento bancário (${fitId}) registado para reconciliação em ${company.name}.`,
      });
      setManualDesc('');
      setManualRef('');
      setManualAmount('');
      setShowManualForm(false);
    } catch (err: any) {
      setFeedback({
        type: 'error',
        message: err.message || 'Não foi possível registar o movimento bancário.',
      });
    } finally {
      setIngesting(false);
    }
  };

  const handleReconcile = async (line: BankStatementLineItem) => {
    const targetJournalLineId =
      line.matchedJournalLineId || line.suggestedJournalLineId;
    if (!targetJournalLineId) return;

    setFeedback(null);
    setBusyId(line.id);
    try {
      await onConfirmMatch({
        bankStatementLineId: line.id,
        journalLineId: targetJournalLineId,
        confidence: line.suggestedConfidence || 95,
        reason: line.suggestedReason || 'Correspondência de valor e data confirmada',
      });
      setFeedback({
        type: 'success',
        message: `Movimento bancário ${line.externalFitId} reconciliado com o Diário Geral.`,
      });
    } catch (err: any) {
      setFeedback({
        type: 'error',
        message: err.message || 'Falha na reconciliação.',
      });
    } finally {
      setBusyId(null);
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

      {/* Bank Accounts Treasury Strip */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">
              Reconciliação Bancária & Tesouraria — {company.shortName}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Registe movimentos do extracto bancário ou importe ficheiros OFX/CSV para reconciliar com o Diário Geral
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setShowManualForm(!showManualForm);
                setShowIngestDrawer(false);
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              {showManualForm ? 'Fechar Formulário' : 'Novo Movimento Bancário'}
            </button>

            <button
              type="button"
              onClick={() => {
                setShowIngestDrawer(!showIngestDrawer);
                setShowManualForm(false);
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <Upload className="w-3.5 h-3.5" />
              {showIngestDrawer ? 'Fechar Importação' : 'Importar OFX / CSV'}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {bankAccounts.map((bank) => (
            <div
              key={bank.id}
              className="border border-slate-200 rounded-xl bg-white p-5 flex items-center justify-between gap-4"
            >
              <div className="space-y-1">
                <div className="text-sm font-semibold text-slate-900">
                  {bank.bankName}
                </div>
                <div className="text-xs text-slate-500 font-mono">
                  Conta: {bank.accountNumber} · NIB/IBAN: {bank.iban} · PGC: {bank.glAccountCode}
                </div>
              </div>
              <div className="text-right">
                <div className="text-[11px] text-slate-500">Saldo Contabilístico</div>
                <div className="text-base font-mono font-bold tabular-nums text-slate-900">
                  {formatCurrencyDisplay(bank.currentBalance, bank.currency)}
                </div>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Simple Manual Bank Statement Movement Form */}
      {showManualForm && (
        <section className="border-2 border-slate-900 rounded-xl bg-white p-6 space-y-4 shadow-sm">
          <div className="border-b border-slate-200 pb-3">
            <h3 className="text-sm font-semibold text-slate-900">
              Registar Movimento do Extracto Bancário ({company.shortName})
            </h3>
            <p className="text-xs text-slate-500">
              Adicione um movimento do extracto bancário para cruzar com os lançamentos do Diário Geral.
            </p>
          </div>

          <form
            onSubmit={handleAddManualStatementLine}
            className="grid grid-cols-1 md:grid-cols-6 gap-4 items-end"
          >
            <div>
              <label
                htmlFor="manual-bank-select"
                className="block text-xs font-medium text-slate-700 mb-1"
              >
                Conta Bancária
              </label>
              <select
                id="manual-bank-select"
                value={selectedBankId}
                onChange={(e) => setSelectedBankId(Number(e.target.value))}
                className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg bg-white"
              >
                {bankAccounts.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.bankName}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="manual-date"
                className="block text-xs font-medium text-slate-700 mb-1"
              >
                Data Valor
              </label>
              <input
                id="manual-date"
                type="date"
                value={manualDate}
                onChange={(e) => setManualDate(e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label
                htmlFor="manual-type"
                className="block text-xs font-medium text-slate-700 mb-1"
              >
                Tipo de Movimento
              </label>
              <select
                id="manual-type"
                value={manualType}
                onChange={(e) => setManualType(e.target.value as 'INFLOW' | 'OUTFLOW')}
                className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg bg-white"
              >
                <option value="INFLOW">Entrada (+ Crédito)</option>
                <option value="OUTFLOW">Saída (- Débito)</option>
              </select>
            </div>

            <div>
              <label
                htmlFor="manual-desc"
                className="block text-xs font-medium text-slate-700 mb-1"
              >
                Descrição no Extracto
              </label>
              <input
                id="manual-desc"
                type="text"
                value={manualDesc}
                onChange={(e) => setManualDesc(e.target.value)}
                placeholder="Ex: Transferência Recebida Cliente"
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                required
              />
            </div>

            <div>
              <label
                htmlFor="manual-ref"
                className="block text-xs font-medium text-slate-700 mb-1"
              >
                Nº Doc / Referência
              </label>
              <input
                id="manual-ref"
                type="text"
                value={manualRef}
                onChange={(e) => setManualRef(e.target.value)}
                placeholder="Ex: FACT-PW-AR-001"
                className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label
                htmlFor="manual-amount"
                className="block text-xs font-semibold text-slate-900 mb-1"
              >
                Valor (MZN)
              </label>
              <div className="flex items-center gap-2">
                <input
                  id="manual-amount"
                  type="text"
                  value={manualAmount}
                  onChange={(e) => setManualAmount(e.target.value)}
                  placeholder="50000.00"
                  className="w-full px-3 py-2 text-xs font-mono font-semibold border-2 border-slate-900 rounded-lg"
                  required
                />
                <button
                  type="submit"
                  disabled={ingesting}
                  className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg whitespace-nowrap shrink-0"
                >
                  Guardar
                </button>
              </div>
            </div>
          </form>
        </section>
      )}

      {/* Collapsible OFX / CSV Ingestion Form */}
      {showIngestDrawer && (
        <section className="border border-slate-200 rounded-xl bg-white p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <h3 className="text-sm font-semibold text-slate-900">
              Importar Extracto Bancário Electrónico ({company.shortName})
            </h3>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setFormat('CSV')}
                className={`px-3 py-1 text-xs font-medium rounded-md ${
                  format === 'CSV'
                    ? 'bg-slate-900 text-white'
                    : 'bg-slate-100 text-slate-700'
                }`}
              >
                Formato CSV
              </button>
              <button
                type="button"
                onClick={() => setFormat('OFX')}
                className={`px-3 py-1 text-xs font-medium rounded-md ${
                  format === 'OFX'
                    ? 'bg-slate-900 text-white'
                    : 'bg-slate-100 text-slate-700'
                }`}
              >
                Formato OFX
              </button>
            </div>
          </div>

          <form onSubmit={handleIngest} className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label
                  htmlFor="recon-bank-select"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  Conta Bancária ({company.shortName})
                </label>
                <select
                  id="recon-bank-select"
                  value={selectedBankId}
                  onChange={(e) => setSelectedBankId(Number(e.target.value))}
                  className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg bg-white"
                >
                  {bankAccounts.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.accountNumber} — {b.bankName} ({b.currency})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label
                  htmlFor="recon-format-select"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  Formato do Ficheiro
                </label>
                <select
                  id="recon-format-select"
                  value={format}
                  onChange={(e) => setFormat(e.target.value as 'OFX' | 'CSV')}
                  className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg bg-white"
                >
                  <option value="CSV">CSV (Extracto Bancário Padrão)</option>
                  <option value="OFX">OFX (Open Financial Exchange)</option>
                </select>
              </div>
            </div>

            <div>
              <label
                htmlFor="recon-raw-payload"
                className="block text-xs font-medium text-slate-700 mb-1"
              >
                Conteúdo do Extracto
              </label>
              <textarea
                id="recon-raw-payload"
                rows={6}
                value={rawPayload}
                onChange={(e) => setRawPayload(e.target.value)}
                className="w-full p-3 text-xs font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900"
              />
            </div>

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={ingesting}
                className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg whitespace-nowrap shrink-0"
              >
                {ingesting ? 'A importar...' : 'Importar & Cruzar Movimentos'}
              </button>
            </div>
          </form>
        </section>
      )}

      {/* Statement Lines & Tolerance Match Table */}
      <div className="overflow-x-auto border border-slate-200 rounded-xl bg-white">
        {statementLines.length === 0 ? (
          <div className="p-10 text-center space-y-3">
            <div className="w-10 h-10 rounded-full bg-slate-100 text-slate-700 flex items-center justify-center mx-auto">
              <Landmark className="w-5 h-5" />
            </div>
            <div className="space-y-1">
              <h3 className="text-sm font-semibold text-slate-900">
                Nenhum movimento de extracto bancário registado ({company.shortName})
              </h3>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                Registe um movimento bancário manual ou importe um extracto OFX/CSV para reconciliar entradas e saídas bancárias.
              </p>
            </div>
            <div className="pt-1 flex items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => setShowManualForm(true)}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors"
              >
                <Plus className="w-3.5 h-3.5" />
                Novo Movimento Bancário
              </button>
              <button
                type="button"
                onClick={() => setShowIngestDrawer(true)}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors"
              >
                <Upload className="w-3.5 h-3.5" />
                Importar OFX / CSV
              </button>
            </div>
          </div>
        ) : (
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/80 text-[11px] font-semibold text-slate-600">
                <th className="py-3 px-4">Referência Bancária & Data Valor</th>
                <th className="py-3 px-4">Descrição do Movimento & Doc</th>
                <th className="py-3 px-4 text-right">Valor (MZN)</th>
                <th className="py-3 px-4">Lançamento Correspondente</th>
                <th className="py-3 px-4 text-right">Confiança</th>
                <th className="py-3 px-4">Estado</th>
                <th className="py-3 px-4 text-right">Acção</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-xs">
              {statementLines.map((line) => {
                const hasCandidate = Boolean(
                  line.matchedJournalLineId || line.suggestedJournalLineId
                );

                return (
                  <tr key={line.id} className="hover:bg-slate-50/60 transition-colors">
                    <td className="py-3 px-4">
                      <div className="font-mono font-semibold text-slate-900">
                        {line.externalFitId}
                      </div>
                      <div className="text-[11px] text-slate-500 font-mono">
                        Data Valor: {line.transactionDate}
                      </div>
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-medium text-slate-900">{line.description}</div>
                      <div className="text-[11px] text-slate-500 font-mono">
                        Doc Ref: {line.referenceCode || 'N/A'}
                      </div>
                    </td>
                    <td
                      className={`py-3 px-4 text-right font-mono tabular-nums font-semibold ${
                        line.amount.startsWith('-')
                          ? 'text-slate-900'
                          : 'text-emerald-700'
                      }`}
                    >
                      {formatCurrencyDisplay(line.amount, line.currency)}
                    </td>
                    <td className="py-3 px-4">
                      {line.matchedEntryNumber ? (
                        <div>
                          <div className="font-mono font-semibold text-slate-900">
                            {line.matchedEntryNumber} · Data: {line.matchedEntryDate}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            Correspondência por valor, data e documento
                          </div>
                        </div>
                      ) : (
                        <span className="text-slate-400">
                          Sem lançamento pendente correspondente
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-slate-800">
                      {line.suggestedConfidence > 0
                        ? `${line.suggestedConfidence}%`
                        : '—'}
                    </td>
                    <td className="py-3 px-4">
                      <span
                        className={`font-semibold text-[11px] ${
                          line.status === 'RECONCILED'
                            ? 'text-emerald-700'
                            : 'text-amber-700'
                        }`}
                      >
                        {line.status}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        {line.status === 'RECONCILED' ? (
                          <span className="text-[11px] font-medium text-emerald-700 mr-1">
                            Reconciliado
                          </span>
                        ) : hasCandidate ? (
                          <button
                            type="button"
                            disabled={busyId === line.id}
                            onClick={() => handleReconcile(line)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
                          >
                            <Link2 className="w-3.5 h-3.5" />
                            {busyId === line.id ? 'A reconciliar...' : 'Confirmar Reconciliação'}
                          </button>
                        ) : null}

                        <button
                          type="button"
                          disabled={busyId === line.id}
                          onClick={async () => {
                            setFeedback(null);
                            setBusyId(line.id);
                            try {
                              await onDeleteLine(line.id);
                              setFeedback({
                                type: 'success',
                                message: `Movimento bancário ${line.externalFitId} eliminado com sucesso.`,
                              });
                            } catch (err: any) {
                              setFeedback({
                                type: 'error',
                                message: err.message || 'Não foi possível eliminar o movimento.',
                              });
                            } finally {
                              setBusyId(null);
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
    </div>
  );
};
