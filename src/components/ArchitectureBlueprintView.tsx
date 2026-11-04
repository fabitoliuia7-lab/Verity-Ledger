import React, { useState } from 'react';
import {
  POSTGRESQL_DDL_SPECIFICATION,
  CONCURRENCY_AND_LOCKING_PATTERNS,
  SAMPLE_API_PAYLOADS,
} from '../lib/architecture-spec.ts';
import { Copy, Check } from 'lucide-react';

export const ArchitectureBlueprintView: React.FC = () => {
  const [activeDocTab, setActiveDocTab] = useState<'DDL' | 'LOCKING' | 'PAYLOADS'>('DDL');
  const [copied, setCopied] = useState(false);

  const handleCopy = (text: string) => {
    navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">
            Enterprise FinTech Backend Architecture & PostgreSQL 16+ Specification
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Complete relational DDL, DEFERRABLE constraint triggers, SELECT ... FOR UPDATE concurrency control, and Idempotent REST API contracts
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
          <button
            type="button"
            onClick={() => setActiveDocTab('DDL')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              activeDocTab === 'DDL'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            1. PostgreSQL DDL & Triggers
          </button>
          <button
            type="button"
            onClick={() => setActiveDocTab('LOCKING')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              activeDocTab === 'LOCKING'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            2. ACID Locking & Idempotency
          </button>
          <button
            type="button"
            onClick={() => setActiveDocTab('PAYLOADS')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              activeDocTab === 'PAYLOADS'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            3. REST API Request / Response Payloads
          </button>
        </div>
      </div>

      {/* Architectural Pillars Summary Grid */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <div className="border border-slate-200 rounded-xl bg-white p-4 space-y-1.5">
          <div className="text-xs font-semibold text-slate-900">
            01. Zero Floating-Point Drift
          </div>
          <p className="text-xs text-slate-600 leading-relaxed">
            All monetary columns use <code className="font-mono">NUMERIC(19, 4)</code> and FX rates use{' '}
            <code className="font-mono">NUMERIC(18, 8)</code>. Application math operates on scaled{' '}
            <code className="font-mono">BigInt</code> fixed-point integers.
          </p>
        </div>

        <div className="border border-slate-200 rounded-xl bg-white p-4 space-y-1.5">
          <div className="text-xs font-semibold text-slate-900">
            02. Deferred Balance Trigger
          </div>
          <p className="text-xs text-slate-600 leading-relaxed">
            A PostgreSQL <code className="font-mono">DEFERRABLE INITIALLY DEFERRED</code> constraint trigger verifies{' '}
            <code className="font-mono">SUM(debit) == SUM(credit)</code> at transaction <code className="font-mono">COMMIT</code>.
          </p>
        </div>

        <div className="border border-slate-200 rounded-xl bg-white p-4 space-y-1.5">
          <div className="text-xs font-semibold text-slate-900">
            03. Pessimistic Concurrency
          </div>
          <p className="text-xs text-slate-600 leading-relaxed">
            Invoice settlements and bank balance updates acquire row-level locks via{' '}
            <code className="font-mono">SELECT ... FOR UPDATE</code> in deterministic key order to prevent race conditions.
          </p>
        </div>

        <div className="border border-slate-200 rounded-xl bg-white p-4 space-y-1.5">
          <div className="text-xs font-semibold text-slate-900">
            04. Counter-Entry Immutability
          </div>
          <p className="text-xs text-slate-600 leading-relaxed">
            Database triggers prohibit <code className="font-mono">DELETE</code> on ledger tables. Cancellations post an additive balancing counter-entry and seal the original row.
          </p>
        </div>
      </div>

      {activeDocTab === 'DDL' && (
        <div className="border border-slate-200 rounded-xl bg-slate-900 text-slate-100 overflow-hidden">
          <div className="flex items-center justify-between px-5 py-3 border-b border-slate-800 bg-slate-950">
            <span className="text-xs font-mono text-slate-300">
              schema.sql — Production PostgreSQL 16+ Relational Schema & Constraint Triggers
            </span>
            <button
              type="button"
              onClick={() => handleCopy(POSTGRESQL_DDL_SPECIFICATION)}
              className="inline-flex items-center gap-1.5 px-3 py-1 text-xs font-medium text-slate-200 bg-slate-800 hover:bg-slate-700 rounded-md"
            >
              {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              {copied ? 'Copied SQL' : 'Copy DDL'}
            </button>
          </div>
          <pre className="p-5 text-xs font-mono leading-relaxed overflow-x-auto">
            {POSTGRESQL_DDL_SPECIFICATION}
          </pre>
        </div>
      )}

      {activeDocTab === 'LOCKING' && (
        <div className="border border-slate-200 rounded-xl bg-slate-900 text-slate-100 overflow-hidden">
          <div className="flex items-center justify-between px-5 py-3 border-b border-slate-800 bg-slate-950">
            <span className="text-xs font-mono text-slate-300">
              settlement-service.ts — Pessimistic Locking (SELECT ... FOR UPDATE) & Idempotency Pattern
            </span>
            <button
              type="button"
              onClick={() => handleCopy(CONCURRENCY_AND_LOCKING_PATTERNS)}
              className="inline-flex items-center gap-1.5 px-3 py-1 text-xs font-medium text-slate-200 bg-slate-800 hover:bg-slate-700 rounded-md"
            >
              {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              {copied ? 'Copied Code' : 'Copy Pattern'}
            </button>
          </div>
          <pre className="p-5 text-xs font-mono leading-relaxed overflow-x-auto">
            {CONCURRENCY_AND_LOCKING_PATTERNS}
          </pre>
        </div>
      )}

      {activeDocTab === 'PAYLOADS' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="border border-slate-200 rounded-xl bg-slate-900 text-slate-100 overflow-hidden">
            <div className="px-5 py-3 border-b border-slate-800 bg-slate-950 text-xs font-mono text-slate-300">
              POST /api/journal-entries (Multi-Currency Double-Entry Posting)
            </div>
            <pre className="p-5 text-xs font-mono leading-relaxed overflow-x-auto">
              {JSON.stringify(SAMPLE_API_PAYLOADS.postJournalEntry, null, 2)}
            </pre>
          </div>

          <div className="border border-slate-200 rounded-xl bg-slate-900 text-slate-100 overflow-hidden">
            <div className="px-5 py-3 border-b border-slate-800 bg-slate-950 text-xs font-mono text-slate-300">
              POST /api/invoices/settle (AP Early Discount / Penalty Settlement)
            </div>
            <pre className="p-5 text-xs font-mono leading-relaxed overflow-x-auto">
              {JSON.stringify(SAMPLE_API_PAYLOADS.settleInvoice, null, 2)}
            </pre>
          </div>
        </div>
      )}
    </div>
  );
};
