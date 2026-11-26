import React, { useState, useEffect, useCallback } from 'react';
import { signInWithPopup, signOut, onAuthStateChanged, User } from 'firebase/auth';
import { auth, googleAuthProvider, isFirebaseConfigured } from './lib/firebase.ts';
import {
  COMPANIES,
  CompanyCode,
  CompanyProfile,
  ErpSnapshotData,
  formatCurrencyDisplay,
} from './types/erp.ts';
import { QuickBooksDashboardView } from './components/QuickBooksDashboardView.tsx';
import { LedgerView } from './components/LedgerView.tsx';
import { ApArView } from './components/ApArView.tsx';
import { ReconciliationView } from './components/ReconciliationView.tsx';
import { ReportsAndAuditView } from './components/ReportsAndAuditView.tsx';
import { addMoney, subtractMoney } from './lib/financial-engine.ts';
import { Building2, Trash2, Settings } from 'lucide-react';

type NavTab = 'DASHBOARD' | 'AP_AR' | 'RECONCILIATION' | 'LEDGER' | 'REPORTS';

export default function App() {
  const [activeCompanyCode, setActiveCompanyCode] = useState<CompanyCode>('PRIMEWAY');
  const [customProfiles, setCustomProfiles] = useState<Record<CompanyCode, CompanyProfile>>(() => {
    try {
      const saved = localStorage.getItem('erp_company_profiles_mz');
      if (saved) return { ...COMPANIES, ...JSON.parse(saved) };
    } catch {
      // ignore storage errors
    }
    return COMPANIES;
  });
  const [showEditProfile, setShowEditProfile] = useState<boolean>(false);
  const [confirmingReset, setConfirmingReset] = useState<boolean>(false);
  const [resetting, setResetting] = useState<boolean>(false);
  const [activeTab, setActiveTab] = useState<NavTab>('DASHBOARD');
  const [showComposer, setShowComposer] = useState<boolean>(true);
  const [snapshot, setSnapshot] = useState<ErpSnapshotData | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [idToken, setIdToken] = useState<string | null>(null);
  const [signingIn, setSigningIn] = useState<boolean>(false);
  const [authNotice, setAuthNotice] = useState<string | null>(null);
  const signingInRef = React.useRef<boolean>(false);

  const activeCompany = customProfiles[activeCompanyCode] || COMPANIES[activeCompanyCode];

  useEffect(() => {
    if (!auth) return;
    const unsub = onAuthStateChanged(auth, async (user) => {
      setCurrentUser(user);
      if (user) {
        setAuthNotice(null);
        try {
          const token = await user.getIdToken();
          setIdToken(token);
          await fetch('/api/auth/sync', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`,
            },
          });
        } catch {
          // Non-fatal profile sync error; user remains authenticated
        }
      } else {
        setIdToken(null);
      }
    });
    return () => unsub();
  }, []);

  const authHeaders = useCallback(
    (extra: Record<string, string> = {}) => {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        ...extra,
      };
      if (idToken) {
        headers.Authorization = `Bearer ${idToken}`;
      }
      return headers;
    },
    [idToken]
  );

  const loadSnapshot = useCallback(
    async (companyToLoad: CompanyCode = activeCompanyCode) => {
      try {
        setError(null);
        const res = await fetch(`/api/erp/snapshot?company=${companyToLoad}`, {
          headers: authHeaders(),
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || 'Unable to load financial data');
        }
        setSnapshot(data);
      } catch (err: any) {
        setError(err.message || 'Unable to load financial data');
      } finally {
        setLoading(false);
      }
    },
    [activeCompanyCode, authHeaders]
  );

  useEffect(() => {
    setLoading(true);
    loadSnapshot(activeCompanyCode);
  }, [activeCompanyCode, loadSnapshot]);

  const handleGoogleSignIn = async () => {
    if (!auth || signingInRef.current) return;
    signingInRef.current = true;
    setSigningIn(true);
    setAuthNotice(null);
    try {
      await signInWithPopup(auth, googleAuthProvider);
    } catch (err: any) {
      const code = err?.code || '';
      if (
        code === 'auth/cancelled-popup-request' ||
        code === 'auth/popup-closed-by-user'
      ) {
        // User closed the sign-in window or cancelled the popup
      } else if (code === 'auth/popup-blocked') {
        setAuthNotice(
          'O navegador bloqueou a janela de início de sessão Google. Permita popups para este site e tente novamente.'
        );
      } else {
        setAuthNotice(
          err?.message || 'Não foi possível concluir o início de sessão Google.'
        );
      }
    } finally {
      signingInRef.current = false;
      setSigningIn(false);
    }
  };

  const kpiMetrics = React.useMemo(() => {
    if (!snapshot) {
      return {
        totalCashMzn: '0.0000',
        openReceivables: '0.0000',
        openPayables: '0.0000',
        accrualNetIncome: '0.0000',
        unreconciledCount: 0,
      };
    }

    const totalCashMzn = snapshot.reports.cashFlowStatement.totalEndingCash;
    let openReceivables = '0.0000';
    for (const ar of snapshot.accountsReceivable) {
      if (ar.status !== 'PAID' && ar.status !== 'CANCELLED') {
        openReceivables = addMoney(
          openReceivables,
          subtractMoney(ar.originalAmount, ar.receivedAmount)
        );
      }
    }

    let openPayables = '0.0000';
    for (const ap of snapshot.accountsPayable) {
      if (ap.status !== 'PAID' && ap.status !== 'CANCELLED') {
        openPayables = addMoney(
          openPayables,
          subtractMoney(ap.originalAmount, ap.paidAmount)
        );
      }
    }

    const unreconciledCount = snapshot.bankStatementLines.filter(
      (b) => b.status !== 'RECONCILED'
    ).length;

    return {
      totalCashMzn,
      openReceivables,
      openPayables,
      accrualNetIncome: snapshot.reports.accrualIncomeStatement.netIncome,
      unreconciledCount,
    };
  }, [snapshot]);

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      {/* Strict 3-Zone Top Bar Contract */}
      <header className="flex items-center justify-between gap-8 px-6 py-4 bg-white border-b border-slate-200 sticky top-0 z-30">
        {/* Zone 1: Single text element wordmark */}
        <a
          href="#top"
          onClick={(e) => {
            e.preventDefault();
            setActiveTab('DASHBOARD');
          }}
          className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
        >
          {activeCompany.shortName}
        </a>

        {/* Zone 2: Essential QuickBooks-style navigation links */}
        <nav
          aria-label="Primary ERP Navigation"
          className="flex items-center gap-6 text-sm font-medium text-slate-600 overflow-x-auto"
        >
          <a
            href="#dashboard"
            data-testid="nav-tab-dashboard"
            onClick={(e) => {
              e.preventDefault();
              setActiveTab('DASHBOARD');
            }}
            className={`py-1 transition-colors whitespace-nowrap shrink-0 border-b-2 ${
              activeTab === 'DASHBOARD'
                ? 'text-slate-900 border-slate-900 font-semibold'
                : 'border-transparent hover:text-slate-900'
            }`}
          >
            Visão Geral & Registo Rápido
          </a>
          <a
            href="#ap-ar"
            data-testid="nav-tab-ap-ar"
            onClick={(e) => {
              e.preventDefault();
              setActiveTab('AP_AR');
            }}
            className={`py-1 transition-colors whitespace-nowrap shrink-0 border-b-2 ${
              activeTab === 'AP_AR'
                ? 'text-slate-900 border-slate-900 font-semibold'
                : 'border-transparent hover:text-slate-900'
            }`}
          >
            Facturas (Clientes & Fornecedores)
          </a>
          <a
            href="#reconciliation"
            data-testid="nav-tab-reconciliation"
            onClick={(e) => {
              e.preventDefault();
              setActiveTab('RECONCILIATION');
            }}
            className={`py-1 transition-colors whitespace-nowrap shrink-0 border-b-2 ${
              activeTab === 'RECONCILIATION'
                ? 'text-slate-900 border-slate-900 font-semibold'
                : 'border-transparent hover:text-slate-900'
            }`}
          >
            Bancos & Reconciliação
          </a>
          <a
            href="#ledger"
            data-testid="nav-tab-ledger"
            onClick={(e) => {
              e.preventDefault();
              setActiveTab('LEDGER');
            }}
            className={`py-1 transition-colors whitespace-nowrap shrink-0 border-b-2 ${
              activeTab === 'LEDGER'
                ? 'text-slate-900 border-slate-900 font-semibold'
                : 'border-transparent hover:text-slate-900'
            }`}
          >
            Diário & Balancete
          </a>
          <a
            href="#reports"
            data-testid="nav-tab-reports"
            onClick={(e) => {
              e.preventDefault();
              setActiveTab('REPORTS');
            }}
            className={`py-1 transition-colors whitespace-nowrap shrink-0 border-b-2 ${
              activeTab === 'REPORTS'
                ? 'text-slate-900 border-slate-900 font-semibold'
                : 'border-transparent hover:text-slate-900'
            }`}
          >
            Relatórios (DRE & PDF/CSV)
          </a>
        </nav>

        {/* Zone 3: 1 primary action */}
        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            data-testid="header-new-entry-btn"
            onClick={() => {
              setActiveTab('DASHBOARD');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
          >
            + Novo Registo
          </button>
        </div>
      </header>

      {/* Main Content Container */}
      <main className="flex-1 max-w-[1400px] w-full mx-auto px-6 py-8 space-y-8">
        {/* Executive Context & Business Switcher Bar */}
        <div className="flex flex-wrap items-end justify-between gap-6 border-b border-slate-200 pb-6">
          <div className="space-y-1.5">
            <div className="text-xs text-slate-500">
              {activeCompany.subtitle} · NUIT: {activeCompany.nuit} · Moeda Base: Metical (MZN)
            </div>
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
              {activeCompany.name}
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-4">
            {/* Multi-Business Switcher: Primeway Invest e Logística vs Edunova Moçambique */}
            <div
              role="group"
              aria-label="Seleccionar Empresa"
              className="flex items-center gap-1 p-1 bg-slate-200/80 rounded-xl"
            >
              <button
                type="button"
                data-testid="company-switcher-PRIMEWAY"
                onClick={() => setActiveCompanyCode('PRIMEWAY')}
                className={`inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold rounded-lg transition-all whitespace-nowrap shrink-0 ${
                  activeCompanyCode === 'PRIMEWAY'
                    ? 'bg-slate-900 text-white shadow-xs'
                    : 'text-slate-700 hover:text-slate-900'
                }`}
              >
                <Building2 className="w-3.5 h-3.5" />
                1. Primeway Invest e Logística
              </button>
              <button
                type="button"
                data-testid="company-switcher-EDUNOVA"
                onClick={() => setActiveCompanyCode('EDUNOVA')}
                className={`inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold rounded-lg transition-all whitespace-nowrap shrink-0 ${
                  activeCompanyCode === 'EDUNOVA'
                    ? 'bg-slate-900 text-white shadow-xs'
                    : 'text-slate-700 hover:text-slate-900'
                }`}
              >
                <Building2 className="w-3.5 h-3.5" />
                2. Edunova Moçambique
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs">
              <button
                type="button"
                data-testid="edit-company-profile-btn"
                onClick={() => setShowEditProfile(!showEditProfile)}
                className="inline-flex items-center gap-1.5 px-3 py-2 font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
              >
                <Settings className="w-3.5 h-3.5" />
                Editar NUIT / Empresa
              </button>

              {!confirmingReset ? (
                <button
                  type="button"
                  data-testid="reset-company-data-btn"
                  onClick={() => setConfirmingReset(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 font-medium text-red-700 bg-white border border-red-200 rounded-lg hover:bg-red-50 transition-colors whitespace-nowrap shrink-0"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Limpar Dados da Empresa
                </button>
              ) : (
                <div className="inline-flex items-center gap-1.5 bg-red-50 border border-red-200 rounded-lg px-2.5 py-1">
                  <span className="text-[11px] font-semibold text-red-800">
                    Confirmar limpeza total?
                  </span>
                  <button
                    type="button"
                    data-testid="confirm-reset-company-btn"
                    disabled={resetting}
                    onClick={async () => {
                      setResetting(true);
                      try {
                        await fetch('/api/erp/reset', {
                          method: 'POST',
                          headers: authHeaders(),
                          body: JSON.stringify({ companyCode: activeCompanyCode }),
                        });
                        setConfirmingReset(false);
                        await loadSnapshot(activeCompanyCode);
                      } finally {
                        setResetting(false);
                      }
                    }}
                    className="px-2.5 py-1 text-[11px] font-bold text-white bg-red-700 hover:bg-red-800 rounded"
                  >
                    {resetting ? 'A limpar...' : 'Sim, Limpar Tudo'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmingReset(false)}
                    className="px-2 py-1 text-[11px] font-medium text-slate-700 hover:underline"
                  >
                    Cancelar
                  </button>
                </div>
              )}

              {isFirebaseConfigured && auth && (
                currentUser ? (
                  <div className="flex items-center gap-3">
                    <span className="text-slate-600">
                      Sessão: <strong className="text-slate-900">{currentUser.email}</strong>
                    </span>
                    <button
                      type="button"
                      onClick={() => auth && signOut(auth)}
                      className="px-3 py-1.5 font-medium text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-100 whitespace-nowrap shrink-0"
                    >
                      Terminar Sessão
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    disabled={signingIn}
                    onClick={handleGoogleSignIn}
                    className="px-3.5 py-2 font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
                  >
                    {signingIn ? 'A autenticar...' : 'Iniciar Sessão Google'}
                  </button>
                )
              )}
            </div>
          </div>
        </div>

        {/* Editable Company Fiscal Profile Drawer (NUIT, Name, Location) */}
        {showEditProfile && (
          <section className="border-2 border-slate-900 rounded-xl bg-white p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div>
                <h2 className="text-sm font-bold text-slate-900">
                  Configurar Dados Fiscais da Empresa ({activeCompany.shortName})
                </h2>
                <p className="text-xs text-slate-500">
                  Personalize o Nome Oficial, NUIT e Sede que constam no sistema e nos relatórios PDF/CSV exportados.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowEditProfile(false)}
                className="text-xs font-semibold text-slate-600 hover:text-slate-900"
              >
                Fechar
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Nome Oficial da Empresa
                </label>
                <input
                  type="text"
                  value={activeCompany.name}
                  onChange={(e) => {
                    const updated = {
                      ...customProfiles,
                      [activeCompanyCode]: {
                        ...activeCompany,
                        name: e.target.value,
                        shortName: e.target.value,
                      },
                    };
                    setCustomProfiles(updated);
                    localStorage.setItem('erp_company_profiles_mz', JSON.stringify(updated));
                  }}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  NUIT (Número Único de Identificação Tributária)
                </label>
                <input
                  type="text"
                  value={activeCompany.nuit}
                  onChange={(e) => {
                    const updated = {
                      ...customProfiles,
                      [activeCompanyCode]: {
                        ...activeCompany,
                        nuit: e.target.value,
                      },
                    };
                    setCustomProfiles(updated);
                    localStorage.setItem('erp_company_profiles_mz', JSON.stringify(updated));
                  }}
                  className="w-full px-3 py-2 text-xs font-mono font-semibold border border-slate-300 rounded-lg"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Domicílio Fiscal / Sede
                </label>
                <input
                  type="text"
                  value={activeCompany.location}
                  onChange={(e) => {
                    const updated = {
                      ...customProfiles,
                      [activeCompanyCode]: {
                        ...activeCompany,
                        location: e.target.value,
                      },
                    };
                    setCustomProfiles(updated);
                    localStorage.setItem('erp_company_profiles_mz', JSON.stringify(updated));
                  }}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                />
              </div>
            </div>
          </section>
        )}

        {authNotice && (
          <div
            role="status"
            className="flex items-center justify-between gap-4 px-4 py-3 border border-amber-200 bg-amber-50 text-amber-900 rounded-lg text-xs"
          >
            <span>{authNotice}</span>
            <button
              type="button"
              onClick={() => setAuthNotice(null)}
              className="font-medium underline hover:text-amber-700 whitespace-nowrap shrink-0"
            >
              Fechar
            </button>
          </div>
        )}

        {/* Full-Width 4-Column Executive KPI Strip */}
        <section
          aria-label="Key Financial Position Indicators"
          className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4"
        >
          <div className="border border-slate-200 rounded-xl bg-white p-5 space-y-1">
            <div className="text-xs text-slate-500">
              Disponibilidades em Caixa e Bancos
            </div>
            <div className="text-xl font-mono font-bold tabular-nums text-slate-900">
              {formatCurrencyDisplay(kpiMetrics.totalCashMzn, 'MZN')}
            </div>
            <div className="text-[11px] text-slate-500">
              Millennium bim & Standard Bank ({activeCompany.shortName})
            </div>
          </div>

          <div className="border border-slate-200 rounded-xl bg-white p-5 space-y-1">
            <div className="text-xs text-slate-500">
              Clientes — Contas a Receber (AR)
            </div>
            <div className="text-xl font-mono font-bold tabular-nums text-slate-900">
              {formatCurrencyDisplay(kpiMetrics.openReceivables, 'MZN')}
            </div>
            <div className="text-[11px] text-slate-500">
              {snapshot?.accountsReceivable.length || 0} facturas emitidas em {activeCompany.shortName}
            </div>
          </div>

          <div className="border border-slate-200 rounded-xl bg-white p-5 space-y-1">
            <div className="text-xs text-slate-500">
              Fornecedores — Contas a Pagar (AP)
            </div>
            <div className="text-xl font-mono font-bold tabular-nums text-slate-900">
              {formatCurrencyDisplay(kpiMetrics.openPayables, 'MZN')}
            </div>
            <div className="text-[11px] text-slate-500">
              {snapshot?.accountsPayable.length || 0} facturas de fornecedores em {activeCompany.shortName}
            </div>
          </div>

          <div className="border border-slate-200 rounded-xl bg-white p-5 space-y-1">
            <div className="text-xs text-slate-500">
              Resultado Operacional Líquido (DRE)
            </div>
            <div className="text-xl font-mono font-bold tabular-nums text-emerald-700">
              {formatCurrencyDisplay(kpiMetrics.accrualNetIncome, 'MZN')}
            </div>
            <div className="text-[11px] text-slate-500">
              {kpiMetrics.unreconciledCount} movimentos bancários por reconciliar
            </div>
          </div>
        </section>

        {/* Loading / Error / View Switcher */}
        {loading ? (
          <div className="border border-slate-200 rounded-xl bg-white p-8 space-y-4">
            <div className="h-5 w-64 bg-slate-200 rounded animate-pulse" />
            <div className="h-32 w-full bg-slate-100 rounded animate-pulse" />
          </div>
        ) : error ? (
          <div
            role="alert"
            className="border border-red-200 bg-red-50 text-red-900 rounded-xl p-6 flex items-center justify-between"
          >
            <div className="space-y-1">
              <div className="font-semibold text-sm">
                Não foi possível carregar os dados financeiros
              </div>
              <div className="text-xs text-red-700">{error}</div>
            </div>
            <button
              type="button"
              onClick={() => loadSnapshot(activeCompanyCode)}
              className="px-4 py-2 text-xs font-semibold text-white bg-red-700 hover:bg-red-800 rounded-lg"
            >
              Tentar Novamente
            </button>
          </div>
        ) : snapshot ? (
          <>
            {activeTab === 'DASHBOARD' && (
              <QuickBooksDashboardView
                company={activeCompany}
                accounts={snapshot.accounts}
                costCenters={snapshot.costCenters}
                bankAccounts={snapshot.bankAccounts}
                journalEntries={snapshot.journalEntries}
                payables={snapshot.accountsPayable}
                receivables={snapshot.accountsReceivable}
                reports={snapshot.reports}
                onPostJournalEntry={async (payload) => {
                  const res = await fetch('/api/journal-entries', {
                    method: 'POST',
                    headers: authHeaders({
                      'Idempotency-Key': payload.idempotencyKey,
                    }),
                    body: JSON.stringify({
                      ...payload,
                      companyCode: activeCompanyCode,
                    }),
                  });
                  const data = await res.json();
                  if (!res.ok) throw new Error(data.error || 'Failed to post journal entry');
                  await loadSnapshot(activeCompanyCode);
                }}
                onCreateInvoice={async (payload) => {
                  const res = await fetch('/api/invoices', {
                    method: 'POST',
                    headers: authHeaders(),
                    body: JSON.stringify({
                      ...payload,
                      companyCode: activeCompanyCode,
                    }),
                  });
                  const data = await res.json();
                  if (!res.ok) throw new Error(data.error || 'Failed to create invoice');
                  await loadSnapshot(activeCompanyCode);
                }}
                onSettleInvoice={async (payload) => {
                  const res = await fetch('/api/invoices/settle', {
                    method: 'POST',
                    headers: authHeaders(),
                    body: JSON.stringify({
                      ...payload,
                      companyCode: activeCompanyCode,
                    }),
                  });
                  const data = await res.json();
                  if (!res.ok) throw new Error(data.error || 'Failed to settle invoice');
                  await loadSnapshot(activeCompanyCode);
                }}
                onDeleteEntry={async (entryId) => {
                  const res = await fetch(
                    `/api/journal-entries/${entryId}?company=${activeCompanyCode}`,
                    {
                      method: 'DELETE',
                      headers: authHeaders(),
                    }
                  );
                  const data = await res.json();
                  if (!res.ok) throw new Error(data.error || 'Failed to delete journal entry');
                  await loadSnapshot(activeCompanyCode);
                }}
                onDeleteInvoice={async (kind, invoiceId) => {
                  const res = await fetch(
                    `/api/invoices/${kind}/${invoiceId}?company=${activeCompanyCode}`,
                    {
                      method: 'DELETE',
                      headers: authHeaders(),
                    }
                  );
                  const data = await res.json();
                  if (!res.ok) throw new Error(data.error || 'Failed to delete invoice');
                  await loadSnapshot(activeCompanyCode);
                }}
                onNavigateTab={(tab) => setActiveTab(tab)}
              />
            )}

            {activeTab === 'LEDGER' && (
              <LedgerView
                company={activeCompany}
                accounts={snapshot.accounts}
                costCenters={snapshot.costCenters}
                periods={snapshot.accountingPeriods}
                journalEntries={snapshot.journalEntries}
                showComposer={showComposer}
                setShowComposer={setShowComposer}
                onPostJournalEntry={async (payload) => {
                  const res = await fetch('/api/journal-entries', {
                    method: 'POST',
                    headers: authHeaders({
                      'Idempotency-Key': payload.idempotencyKey,
                    }),
                    body: JSON.stringify({
                      ...payload,
                      companyCode: activeCompanyCode,
                    }),
                  });
                  const data = await res.json();
                  if (!res.ok) throw new Error(data.error || 'Failed to post journal entry');
                  await loadSnapshot(activeCompanyCode);
                }}
                onCreateAccount={async (payload) => {
                  const res = await fetch('/api/accounts', {
                    method: 'POST',
                    headers: authHeaders(),
                    body: JSON.stringify({
                      ...payload,
                      companyCode: activeCompanyCode,
                    }),
                  });
                  const data = await res.json();
                  if (!res.ok) throw new Error(data.error || 'Failed to create account');
                  await loadSnapshot(activeCompanyCode);
                }}
                onReverseEntry={async (entryId, reason, periodCode) => {
                  const res = await fetch(`/api/journal-entries/${entryId}/reverse`, {
                    method: 'POST',
                    headers: authHeaders(),
                    body: JSON.stringify({
                      companyCode: activeCompanyCode,
                      reversalDate: '2026-11-03',
                      reversalPeriodCode: periodCode,
                      reason,
                    }),
                  });
                  const data = await res.json();
                  if (!res.ok) throw new Error(data.error || 'Failed to reverse journal entry');
                  await loadSnapshot(activeCompanyCode);
                }}
                onDeleteEntry={async (entryId) => {
                  const res = await fetch(
                    `/api/journal-entries/${entryId}?company=${activeCompanyCode}`,
                    {
                      method: 'DELETE',
                      headers: authHeaders(),
                    }
                  );
                  const data = await res.json();
                  if (!res.ok) throw new Error(data.error || 'Failed to delete journal entry');
                  await loadSnapshot(activeCompanyCode);
                }}
              />
            )}

            {activeTab === 'AP_AR' && (
              <ApArView
                company={activeCompany}
                accounts={snapshot.accounts}
                costCenters={snapshot.costCenters}
                payables={snapshot.accountsPayable}
                receivables={snapshot.accountsReceivable}
                onSettleInvoice={async (payload) => {
                  const res = await fetch('/api/invoices/settle', {
                    method: 'POST',
                    headers: authHeaders(),
                    body: JSON.stringify({
                      ...payload,
                      companyCode: activeCompanyCode,
                    }),
                  });
                  const data = await res.json();
                  if (!res.ok) throw new Error(data.error || 'Failed to settle invoice');
                  await loadSnapshot(activeCompanyCode);
                }}
                onCreateInvoice={async (payload) => {
                  const res = await fetch('/api/invoices', {
                    method: 'POST',
                    headers: authHeaders(),
                    body: JSON.stringify({
                      ...payload,
                      companyCode: activeCompanyCode,
                    }),
                  });
                  const data = await res.json();
                  if (!res.ok) throw new Error(data.error || 'Failed to create invoice');
                  await loadSnapshot(activeCompanyCode);
                }}
                onDeleteInvoice={async (kind, invoiceId) => {
                  const res = await fetch(
                    `/api/invoices/${kind}/${invoiceId}?company=${activeCompanyCode}`,
                    {
                      method: 'DELETE',
                      headers: authHeaders(),
                    }
                  );
                  const data = await res.json();
                  if (!res.ok) throw new Error(data.error || 'Failed to delete invoice');
                  await loadSnapshot(activeCompanyCode);
                }}
              />
            )}

            {activeTab === 'RECONCILIATION' && (
              <ReconciliationView
                company={activeCompany}
                bankAccounts={snapshot.bankAccounts}
                statementLines={snapshot.bankStatementLines}
                onIngestStatement={async (payload) => {
                  const res = await fetch('/api/reconciliation/ingest', {
                    method: 'POST',
                    headers: authHeaders(),
                    body: JSON.stringify({
                      ...payload,
                      companyCode: activeCompanyCode,
                    }),
                  });
                  const data = await res.json();
                  if (!res.ok) throw new Error(data.error || 'Failed to import statement');
                  await loadSnapshot(activeCompanyCode);
                }}
                onConfirmMatch={async (payload) => {
                  const res = await fetch('/api/reconciliation/confirm', {
                    method: 'POST',
                    headers: authHeaders(),
                    body: JSON.stringify({
                      ...payload,
                      companyCode: activeCompanyCode,
                    }),
                  });
                  const data = await res.json();
                  if (!res.ok) throw new Error(data.error || 'Failed to confirm match');
                  await loadSnapshot(activeCompanyCode);
                }}
                onDeleteLine={async (lineId) => {
                  const res = await fetch(
                    `/api/reconciliation/lines/${lineId}?company=${activeCompanyCode}`,
                    {
                      method: 'DELETE',
                      headers: authHeaders(),
                    }
                  );
                  const data = await res.json();
                  if (!res.ok) throw new Error(data.error || 'Failed to delete bank statement line');
                  await loadSnapshot(activeCompanyCode);
                }}
              />
            )}

            {activeTab === 'REPORTS' && (
              <ReportsAndAuditView
                company={activeCompany}
                accounts={snapshot.accounts}
                reports={snapshot.reports}
                periods={snapshot.accountingPeriods}
                auditLogs={snapshot.auditLogs}
                onTogglePeriodStatus={async (periodCode, targetStatus) => {
                  const res = await fetch(`/api/periods/${periodCode}/status`, {
                    method: 'POST',
                    headers: authHeaders(),
                    body: JSON.stringify({
                      companyCode: activeCompanyCode,
                      targetStatus,
                    }),
                  });
                  const data = await res.json();
                  if (!res.ok) throw new Error(data.error || 'Failed to update period status');
                  await loadSnapshot(activeCompanyCode);
                }}
              />
            )}
          </>
        ) : null}
      </main>

      {/* Clean Corporate Footer */}
      <footer className="border-t border-slate-200 bg-white px-6 py-4 text-xs text-slate-500">
        <div className="max-w-[1400px] mx-auto flex flex-wrap items-center justify-between gap-4">
          <span>
            {activeCompany.name} — Sistema Integrado de Gestão Financeira & Contabilística
          </span>
          <span>
            Conformidade PGC-NIRF · Maputo, República de Moçambique
          </span>
        </div>
      </footer>
    </div>
  );
}
