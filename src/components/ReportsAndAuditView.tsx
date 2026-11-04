import React, { useState } from 'react';
import {
  AccountItem,
  AccountingPeriodItem,
  AuditLogItem,
  CompanyProfile,
  FinancialReportsData,
  formatCurrencyDisplay,
} from '../types/erp.ts';
import {
  buildDreCsv,
  buildDrePdfBytes,
  buildTrialBalanceCsv,
  buildTrialBalancePdfBytes,
  triggerFileDownload,
} from '../lib/report-exporter.ts';
import {
  Lock,
  Unlock,
  ShieldCheck,
  CheckCircle2,
  AlertTriangle,
  FileDown,
  FileSpreadsheet,
  FileText,
} from 'lucide-react';

interface ReportsAndAuditViewProps {
  company: CompanyProfile;
  accounts: AccountItem[];
  reports: FinancialReportsData;
  periods: AccountingPeriodItem[];
  auditLogs: AuditLogItem[];
  onTogglePeriodStatus: (
    periodCode: string,
    targetStatus: 'OPEN' | 'LOCKED'
  ) => Promise<void>;
}

export const ReportsAndAuditView: React.FC<ReportsAndAuditViewProps> = ({
  company,
  accounts,
  reports,
  periods,
  auditLogs,
  onTogglePeriodStatus,
}) => {
  const [accountingBasis, setAccountingBasis] = useState<'ACCRUAL' | 'CASH'>('ACCRUAL');
  const [busyPeriod, setBusyPeriod] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  const activeDre =
    accountingBasis === 'ACCRUAL'
      ? reports.accrualIncomeStatement
      : reports.cashIncomeStatement;

  const emissionDate = new Date().toISOString().slice(0, 10);
  const slug = company.code === 'EDUNOVA' ? 'Edunova_Mocambique' : 'Primeway_Logistica';

  const handleExportDrePdf = () => {
    const pdfBytes = buildDrePdfBytes(company, reports, accountingBasis, emissionDate);
    const filename = `DRE_${slug}_NUIT_${company.nuit}_${emissionDate}.pdf`;
    triggerFileDownload(pdfBytes, filename, 'application/pdf');
    setFeedback({
      type: 'success',
      message: `Relatório DRE exportado em PDF (${filename}) com cabeçalho fiscal: ${company.name} · NUIT ${company.nuit}.`,
    });
  };

  const handleExportDreCsv = () => {
    const csvContent = buildDreCsv(company, reports, accountingBasis, emissionDate);
    const filename = `DRE_${slug}_NUIT_${company.nuit}_${emissionDate}.csv`;
    triggerFileDownload(csvContent, filename, 'text/csv;charset=utf-8;');
    setFeedback({
      type: 'success',
      message: `Relatório DRE exportado em CSV (${filename}) com cabeçalho fiscal: ${company.name} · NUIT ${company.nuit}.`,
    });
  };

  const handleExportBalancetePdf = () => {
    const pdfBytes = buildTrialBalancePdfBytes(company, accounts, emissionDate);
    const filename = `Balancete_${slug}_NUIT_${company.nuit}_${emissionDate}.pdf`;
    triggerFileDownload(pdfBytes, filename, 'application/pdf');
    setFeedback({
      type: 'success',
      message: `Balancete Geral exportado em PDF (${filename}) com cabeçalho fiscal: ${company.name} · NUIT ${company.nuit}.`,
    });
  };

  const handleExportBalanceteCsv = () => {
    const csvContent = buildTrialBalanceCsv(company, accounts, emissionDate);
    const filename = `Balancete_${slug}_NUIT_${company.nuit}_${emissionDate}.csv`;
    triggerFileDownload(csvContent, filename, 'text/csv;charset=utf-8;');
    setFeedback({
      type: 'success',
      message: `Balancete Geral exportado em CSV (${filename}) com cabeçalho fiscal: ${company.name} · NUIT ${company.nuit}.`,
    });
  };

  const handlePeriodLock = async (
    periodCode: string,
    targetStatus: 'OPEN' | 'LOCKED'
  ) => {
    setFeedback(null);
    setBusyPeriod(periodCode);
    try {
      await onTogglePeriodStatus(periodCode, targetStatus);
      setFeedback({
        type: 'success',
        message: `Período contabilístico ${periodCode} alterado para ${targetStatus}.`,
      });
    } catch (err: any) {
      setFeedback({
        type: 'error',
        message: err.message || 'Não foi possível actualizar o período contabilístico.',
      });
    } finally {
      setBusyPeriod(null);
    }
  };

  return (
    <div className="space-y-10">
      {feedback && (
        <div
          role={feedback.type === 'error' ? 'alert' : 'status'}
          data-testid="export-feedback-banner"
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

      {/* Statutory Export Bar (Mozambique PGC-NIRF Compliance: Company Name & NUIT Header) */}
      <section
        aria-label="Exportação Oficial de Relatórios Financeiros"
        className="border-2 border-slate-900 rounded-xl bg-white p-5 space-y-4 shadow-xs"
      >
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-4">
          <div className="space-y-1">
            <div className="text-[11px] font-mono uppercase tracking-wider text-slate-500">
              República de Moçambique · Conformidade PGC-NIRF (Decreto n.º 70/2009)
            </div>
            <h2 className="text-base font-bold text-slate-900">
              Exportação Oficial de Demonstrações Financeiras (DRE & Balancete)
            </h2>
            <p className="text-xs text-slate-600">
              Cabeçalho Fiscal Obrigatório incluído no documento:{' '}
              <strong className="text-slate-900">{company.name}</strong> ·{' '}
              <strong className="font-mono text-slate-900">NUIT: {company.nuit}</strong> ·{' '}
              <span>{company.location}</span> · <span>Moeda: MZN</span>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              data-testid="export-dre-pdf-btn"
              onClick={handleExportDrePdf}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <FileText className="w-3.5 h-3.5" />
              Exportar DRE (PDF)
            </button>
            <button
              type="button"
              data-testid="export-dre-csv-btn"
              onClick={handleExportDreCsv}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              Exportar DRE (CSV)
            </button>
            <button
              type="button"
              data-testid="export-balancete-pdf-btn"
              onClick={handleExportBalancetePdf}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-slate-800 hover:bg-slate-700 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <FileDown className="w-3.5 h-3.5" />
              Exportar Balancete (PDF)
            </button>
            <button
              type="button"
              data-testid="export-balancete-csv-btn"
              onClick={handleExportBalanceteCsv}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              Exportar Balancete (CSV)
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 text-xs bg-slate-50 p-3.5 rounded-lg border border-slate-200">
          <div>
            <span className="text-slate-500 block">Entidade Selecionada</span>
            <span className="font-semibold text-slate-900">{company.name}</span>
          </div>
          <div>
            <span className="text-slate-500 block">NUIT (Identificação Tributária)</span>
            <span className="font-mono font-bold text-slate-900">{company.nuit}</span>
          </div>
          <div>
            <span className="text-slate-500 block">Domicílio Fiscal & Jurisdição</span>
            <span className="font-medium text-slate-800">{company.location}</span>
          </div>
          <div>
            <span className="text-slate-500 block">Regime DRE Seleccionado</span>
            <span className="font-medium text-slate-800">
              {accountingBasis === 'ACCRUAL'
                ? 'Regime de Acréscimo (PGC-NIRF)'
                : 'Regime de Caixa (Tesouraria)'}
            </span>
          </div>
        </div>
      </section>

      {/* Section 1: Income Statement (Demonstração de Resultados) & Cash Flow Statement */}
      <section className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">
              Demonstração de Resultados (DRE) & Fluxos de Caixa — {company.name}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Demonstrações Financeiras PGC-NIRF Moçambique · NUIT: {company.nuit} · Regime de Acréscimo vs. Regime de Caixa
            </p>
          </div>

          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
            <button
              type="button"
              onClick={() => setAccountingBasis('ACCRUAL')}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                accountingBasis === 'ACCRUAL'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Regime de Acréscimo (PGC-NIRF)
            </button>
            <button
              type="button"
              onClick={() => setAccountingBasis('CASH')}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                accountingBasis === 'CASH'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Regime de Caixa (Tesouraria)
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
          {/* Income Statement (P&L / DRE) */}
          <div className="border border-slate-200 rounded-xl bg-white overflow-hidden">
            <div className="px-5 py-3.5 bg-slate-50/80 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  Demonstração de Resultados (DRE) — {company.shortName}
                </h3>
                <div className="text-[11px] font-mono text-slate-500">
                  NUIT: {company.nuit} · Moeda: MZN
                </div>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleExportDrePdf}
                  className="px-2.5 py-1 text-[11px] font-semibold text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50"
                >
                  PDF
                </button>
                <button
                  type="button"
                  onClick={handleExportDreCsv}
                  className="px-2.5 py-1 text-[11px] font-semibold text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50"
                >
                  CSV
                </button>
              </div>
            </div>

            <div className="p-5 space-y-5 text-xs">
              <div className="space-y-2">
                <div className="font-semibold text-slate-900 border-b border-slate-200 pb-1.5">
                  Rendimentos e Ganhos Operacionais
                </div>
                {activeDre.revenueItems.map((item) => (
                  <div key={item.code} className="flex justify-between py-1">
                    <span className="text-slate-700">
                      <span className="font-mono text-slate-500 mr-2">{item.code}</span>
                      {item.name}
                    </span>
                    <span className="font-mono tabular-nums font-medium text-slate-900">
                      {formatCurrencyDisplay(item.amount, 'MZN')}
                    </span>
                  </div>
                ))}
                <div className="flex justify-between pt-2 border-t border-slate-100 font-semibold text-slate-900">
                  <span>Total de Rendimentos Operacionais</span>
                  <span className="font-mono tabular-nums">
                    {formatCurrencyDisplay(activeDre.totalRevenue, 'MZN')}
                  </span>
                </div>
              </div>

              <div className="space-y-2">
                <div className="font-semibold text-slate-900 border-b border-slate-200 pb-1.5">
                  Gastos e Perdas Operacionais e Financeiros
                </div>
                {activeDre.expenseItems.map((item) => (
                  <div key={item.code} className="flex justify-between py-1">
                    <span className="text-slate-700">
                      <span className="font-mono text-slate-500 mr-2">{item.code}</span>
                      {item.name}
                    </span>
                    <span className="font-mono tabular-nums font-medium text-slate-900">
                      ({formatCurrencyDisplay(item.amount, 'MZN')})
                    </span>
                  </div>
                ))}
                <div className="flex justify-between pt-2 border-t border-slate-100 font-semibold text-slate-900">
                  <span>Total de Gastos Operacionais</span>
                  <span className="font-mono tabular-nums">
                    ({formatCurrencyDisplay(activeDre.totalExpense, 'MZN')})
                  </span>
                </div>
              </div>

              <div className="flex justify-between items-center pt-3 border-t-2 border-slate-900 text-sm font-bold text-slate-900">
                <span>Resultado Líquido do Período ({company.shortName})</span>
                <span
                  className={`font-mono tabular-nums ${
                    activeDre.netIncome.startsWith('-')
                      ? 'text-red-600'
                      : 'text-emerald-700'
                  }`}
                >
                  {formatCurrencyDisplay(activeDre.netIncome, 'MZN')}
                </span>
              </div>
            </div>
          </div>

          {/* Direct Cash Flow Statement & 90-Day Forecast */}
          <div className="border border-slate-200 rounded-xl bg-white overflow-hidden">
            <div className="px-5 py-3.5 bg-slate-50/80 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900">
                Demonstração de Fluxos de Caixa & Previsão (90 Dias)
              </h3>
              <span className="text-xs font-mono text-slate-500">{company.shortName}</span>
            </div>

            <div className="p-5 space-y-5 text-xs">
              <div className="space-y-2">
                <div className="font-semibold text-slate-900 border-b border-slate-200 pb-1.5">
                  1. Fluxos de Caixa Realizados
                </div>
                <div className="flex justify-between py-1">
                  <span className="text-slate-700">Recebimentos de Clientes (Inflows)</span>
                  <span className="font-mono tabular-nums text-emerald-700">
                    +{formatCurrencyDisplay(reports.cashFlowStatement.operatingInflows, 'MZN')}
                  </span>
                </div>
                <div className="flex justify-between py-1">
                  <span className="text-slate-700">Pagamentos a Fornecedores e Pessoal (Outflows)</span>
                  <span className="font-mono tabular-nums text-slate-900">
                    -{formatCurrencyDisplay(reports.cashFlowStatement.operatingOutflows, 'MZN')}
                  </span>
                </div>
                <div className="flex justify-between py-1 font-semibold text-slate-900 border-t border-slate-100">
                  <span>Fluxo de Caixa das Actividades Operacionais</span>
                  <span className="font-mono tabular-nums">
                    {formatCurrencyDisplay(reports.cashFlowStatement.netOperatingCashFlow, 'MZN')}
                  </span>
                </div>
                <div className="flex justify-between py-1">
                  <span className="text-slate-700">Actividades de Investimento</span>
                  <span className="font-mono tabular-nums">
                    {formatCurrencyDisplay(reports.cashFlowStatement.investingCashFlow, 'MZN')}
                  </span>
                </div>
                <div className="flex justify-between py-1">
                  <span className="text-slate-700">
                    Actividades de Financiamento (Capital & Crédito)
                  </span>
                  <span className="font-mono tabular-nums">
                    {formatCurrencyDisplay(reports.cashFlowStatement.financingCashFlow, 'MZN')}
                  </span>
                </div>
                <div className="flex justify-between pt-2 border-t border-slate-200 font-bold text-slate-900">
                  <span>Caixa e Equivalentes de Caixa no Fim do Período</span>
                  <span className="font-mono tabular-nums">
                    {formatCurrencyDisplay(
                      reports.cashFlowStatement.totalEndingCash,
                      'MZN'
                    )}
                  </span>
                </div>
              </div>

              <div className="space-y-2 pt-2">
                <div className="font-semibold text-slate-900 border-b border-slate-200 pb-1.5">
                  2. Previsão de Liquidez a 90 Dias
                </div>
                <div className="flex justify-between py-1">
                  <span className="text-slate-700">
                    Cobranças Previstas de Clientes (AR em Aberto) (+)
                  </span>
                  <span className="font-mono tabular-nums text-emerald-700">
                    +{formatCurrencyDisplay(reports.cashFlowForecast.projectedArInflows, 'MZN')}
                  </span>
                </div>
                <div className="flex justify-between py-1">
                  <span className="text-slate-700">
                    Pagamentos Previstos a Fornecedores (AP em Aberto) (-)
                  </span>
                  <span className="font-mono tabular-nums text-amber-700">
                    -{formatCurrencyDisplay(reports.cashFlowForecast.projectedApOutflows, 'MZN')}
                  </span>
                </div>
                <div className="flex justify-between items-center pt-3 border-t-2 border-slate-900 text-sm font-bold text-slate-900">
                  <span>Posição de Tesouraria Projectada</span>
                  <span className="font-mono tabular-nums text-slate-900">
                    {formatCurrencyDisplay(
                      reports.cashFlowForecast.projectedNetCashPosition,
                      'MZN'
                    )}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Section 2: Accounting Period Closing & Retroactive Lock Control */}
      <section className="space-y-4">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">
            Fecho de Período Contabilístico
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            O fecho mensal bloqueia alterações retroactivas em períodos já encerrados.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {periods.map((p) => {
            const isLocked = p.status === 'LOCKED';
            return (
              <div
                key={p.periodCode}
                className="border border-slate-200 rounded-xl bg-white p-5 space-y-4"
              >
                <div className="flex items-center justify-between">
                  <div>
                    <div className="font-mono text-base font-bold text-slate-900">
                      Período {p.periodCode}
                    </div>
                    <div className="text-xs text-slate-500 font-mono">
                      {p.startDate} a {p.endDate}
                    </div>
                  </div>
                  <span
                    className={`text-xs font-semibold ${
                      isLocked ? 'text-amber-700' : 'text-emerald-700'
                    }`}
                  >
                    {p.status}
                  </span>
                </div>

                <div className="text-[11px] text-slate-500">
                  {isLocked
                    ? 'Período encerrado — lançamentos retroactivos bloqueados'
                    : 'Aberto para lançamentos e liquidações operacionais'}
                </div>

                <button
                  type="button"
                  disabled={busyPeriod === p.periodCode}
                  onClick={() =>
                    handlePeriodLock(p.periodCode, isLocked ? 'OPEN' : 'LOCKED')
                  }
                  className={`w-full inline-flex items-center justify-center gap-1.5 py-2 px-3 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                    isLocked
                      ? 'bg-slate-100 text-slate-800 hover:bg-slate-200'
                      : 'bg-slate-900 text-white hover:bg-slate-800'
                  }`}
                >
                  {isLocked ? (
                    <>
                      <Unlock className="w-3.5 h-3.5" />
                      Reabrir Período {p.periodCode}
                    </>
                  ) : (
                    <>
                      <Lock className="w-3.5 h-3.5" />
                      Fechar Período {p.periodCode}
                    </>
                  )}
                </button>
              </div>
            );
          })}
        </div>
      </section>

      {/* Section 3: Statutory Compliance & Activity Register */}
      <section className="space-y-4">
        <div className="flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-slate-800" />
          <div>
            <h2 className="text-lg font-semibold text-slate-900">
              Registo de Auditoria & Conformidade Fiscal — {company.shortName}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Histórico cronológico de lançamentos, estornos, liquidações e fechos de período.
            </p>
          </div>
        </div>

        <div className="overflow-x-auto border border-slate-200 rounded-xl bg-white">
          {auditLogs.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">
              Nenhuma operação registada no histórico de auditoria de {company.name}. As operações aparecerão automaticamente à medida que lançar movimentos.
            </div>
          ) : (
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/80 text-[11px] font-semibold text-slate-600">
                  <th className="py-3 px-4">Ref #</th>
                  <th className="py-3 px-4">Operação & Documento</th>
                  <th className="py-3 px-4">Utilizador Autorizado</th>
                  <th className="py-3 px-4">Detalhes</th>
                  <th className="py-3 px-4">Código de Verificação</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-xs">
                {auditLogs.map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50/60">
                    <td className="py-2.5 px-4 font-mono text-slate-500">#{log.id}</td>
                    <td className="py-2.5 px-4">
                      <div className="font-semibold text-slate-900">
                        {log.action.replace('_', ' ')}
                      </div>
                      <div className="text-[11px] text-slate-500 font-mono">
                        Doc: {log.entityId}
                      </div>
                    </td>
                    <td className="py-2.5 px-4">
                      <div className="text-slate-800">{log.actorEmail}</div>
                    </td>
                    <td className="py-2.5 px-4 font-mono text-[11px] text-slate-700 max-w-md truncate">
                      {log.newState}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-[11px] text-slate-500">
                      {log.checksum.slice(0, 16).toUpperCase()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </section>
    </div>
  );
};
