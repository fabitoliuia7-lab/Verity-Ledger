import express from 'express';
import path from 'node:path';
import { createServer as createViteServer } from 'vite';
import { optionalAuth, requireAuth, AuthRequest } from './src/middleware/auth.ts';
import { getOrCreateUser } from './src/db/users.ts';
import { pool } from './src/db/index.ts';
import {
  getErpSnapshot,
  createAccountCommand,
  createJournalEntryCommand,
  reverseJournalEntryCommand,
  settleInvoiceCommand,
  createInvoiceCommand,
  ingestBankStatementCommand,
  confirmBankReconciliationCommand,
  toggleAccountingPeriodCommand,
  generateFinancialReports,
  deleteJournalEntryCommand,
  deleteInvoiceCommand,
  deleteBankStatementLineCommand,
  resetCompanyDataCommand,
  DomainRuleError,
} from './src/db/repository.ts';

async function startServer() {
  const app = express();
  const PORT = Number(process.env.PORT) || 3000;

  app.use(express.json({ limit: '2mb' }));

  // Healthcheck endpoint for verifying PostgreSQL / Supabase connectivity
  app.get('/api/health', async (_req, res) => {
    try {
      await pool.query('SELECT 1');
      res.json({ status: 'ok', database: 'connected' });
    } catch (error: any) {
      console.error('Database healthcheck failed:', error);
      res.status(503).json({
        status: 'error',
        database: 'disconnected',
        error: 'Unable to reach PostgreSQL database',
      });
    }
  });

  // Sync Authenticated Firebase User Profile to PostgreSQL
  app.post('/api/auth/sync', requireAuth, async (req: AuthRequest, res) => {
    try {
      const uid = req.user!.uid;
      const email = req.user!.email || 'controller@verityledger.co.mz';
      const user = await getOrCreateUser(uid, email);
      res.json({ user });
    } catch (error: any) {
      console.error('Failed to sync user:', error);
      res.status(500).json({ error: error.message || 'Failed to synchronize user profile' });
    }
  });

  // 1. Full ERP Ledger, AP/AR, Bank Recon & Audit Trail Snapshot (filtered by companyCode)
  app.get('/api/erp/snapshot', optionalAuth, async (req: AuthRequest, res) => {
    try {
      const companyCode = (req.query.company as string) || 'PRIMEWAY';
      const snapshot = await getErpSnapshot(companyCode);
      const reports = await generateFinancialReports(snapshot);
      res.json({ ...snapshot, reports });
    } catch (error: any) {
      console.error('Error in GET /api/erp/snapshot:', error);
      res.status(500).json({ error: error.message || 'Failed to load ERP snapshot' });
    }
  });

  // 1b. Create New PGC-NIRF Account
  app.post('/api/accounts', optionalAuth, async (req: AuthRequest, res) => {
    try {
      const created = await createAccountCommand({
        companyCode: req.body.companyCode || 'PRIMEWAY',
        code: req.body.code,
        name: req.body.name,
        accountType: req.body.accountType,
        cashFlowCategory: req.body.cashFlowCategory,
      });
      res.status(201).json({ account: created });
    } catch (error: any) {
      const status = error instanceof DomainRuleError ? error.statusCode : 500;
      res.status(status).json({ error: error.message || 'Failed to create account' });
    }
  });

  // 2. Post Immutable Double-Entry Journal Entry (with Idempotency Key & Period Lock Guard)
  app.post('/api/journal-entries', optionalAuth, async (req: AuthRequest, res) => {
    try {
      const idempotencyKey =
        (req.headers['idempotency-key'] as string) ||
        req.body.idempotencyKey ||
        `idem-je-${Date.now()}`;

      const actorUid = req.user?.uid || 'controller-session';
      const actorEmail = req.user?.email || 'controller@verityledger.co.mz';

      const result = await createJournalEntryCommand({
        companyCode: req.body.companyCode || 'PRIMEWAY',
        idempotencyKey,
        postingDate: req.body.postingDate,
        periodCode: req.body.periodCode,
        description: req.body.description,
        referenceDoc: req.body.referenceDoc,
        sourceModule: req.body.sourceModule || 'MANUAL_GL',
        transactionCurrency: req.body.transactionCurrency || 'MZN',
        exchangeRate: req.body.exchangeRate || '1.00000000',
        lines: req.body.lines || [],
        actorUid,
        actorEmail,
      });

      res.status(result.idempotentReplay ? 200 : 201).json(result);
    } catch (error: any) {
      const status = error instanceof DomainRuleError ? error.statusCode : 500;
      res.status(status).json({ error: error.message || 'Failed to post journal entry' });
    }
  });

  // 3. Counter-Entry Reversal
  app.post('/api/journal-entries/:id/reverse', optionalAuth, async (req: AuthRequest, res) => {
    try {
      const journalEntryId = Number(req.params.id);
      const idempotencyKey =
        (req.headers['idempotency-key'] as string) ||
        req.body.idempotencyKey ||
        `idem-rev-${journalEntryId}`;

      const actorUid = req.user?.uid || 'controller-session';
      const actorEmail = req.user?.email || 'controller@verityledger.co.mz';

      const result = await reverseJournalEntryCommand({
        companyCode: req.body.companyCode || 'PRIMEWAY',
        journalEntryId,
        reversalDate: req.body.reversalDate || '2026-11-03',
        reversalPeriodCode: req.body.reversalPeriodCode || '2026-11',
        reason: req.body.reason || 'Controller audit adjustment counter-entry',
        idempotencyKey,
        actorUid,
        actorEmail,
      });

      res.status(201).json(result);
    } catch (error: any) {
      const status = error instanceof DomainRuleError ? error.statusCode : 500;
      res.status(status).json({ error: error.message || 'Failed to reverse journal entry' });
    }
  });

  // 4. Create AP/AR Invoice with Automatic Accrual Ledger Posting
  app.post('/api/invoices', optionalAuth, async (req: AuthRequest, res) => {
    try {
      const actorUid = req.user?.uid || 'controller-session';
      const actorEmail = req.user?.email || 'controller@verityledger.co.mz';

      const result = await createInvoiceCommand({
        companyCode: req.body.companyCode || 'PRIMEWAY',
        kind: req.body.kind,
        invoiceNumber: req.body.invoiceNumber,
        counterpartyName: req.body.counterpartyName,
        costCenterCode: req.body.costCenterCode,
        glAccountCode: req.body.glAccountCode,
        issueDate: req.body.issueDate,
        periodCode: req.body.periodCode,
        dueDate: req.body.dueDate,
        earlyDiscountDate: req.body.earlyDiscountDate,
        earlyDiscountRate: req.body.earlyDiscountRate || '0.0200',
        overduePenaltyRate: req.body.overduePenaltyRate || '0.0200',
        dailyInterestRate: req.body.dailyInterestRate || '0.000333',
        currency: req.body.currency || 'MZN',
        exchangeRate: req.body.exchangeRate || '1.00000000',
        originalAmount: req.body.originalAmount,
        actorUid,
        actorEmail,
      });

      res.status(201).json(result);
    } catch (error: any) {
      const status = error instanceof DomainRuleError ? error.statusCode : 500;
      res.status(status).json({ error: error.message || 'Failed to create invoice' });
    }
  });

  // 5. Settle AP/AR Invoice (Partial/Full, Early Discount, Overdue Penalty & Atomic Ledger Entry)
  app.post('/api/invoices/settle', optionalAuth, async (req: AuthRequest, res) => {
    try {
      const idempotencyKey =
        (req.headers['idempotency-key'] as string) ||
        req.body.idempotencyKey ||
        `idem-settle-${req.body.kind}-${req.body.invoiceId}-${Date.now()}`;

      const actorUid = req.user?.uid || 'controller-session';
      const actorEmail = req.user?.email || 'controller@verityledger.co.mz';

      const result = await settleInvoiceCommand({
        companyCode: req.body.companyCode || 'PRIMEWAY',
        kind: req.body.kind,
        invoiceId: Number(req.body.invoiceId),
        paymentDate: req.body.paymentDate,
        periodCode: req.body.periodCode || req.body.paymentDate.slice(0, 7),
        settlementPrincipalAmount: req.body.settlementPrincipalAmount,
        bankGlAccountCode: req.body.bankGlAccountCode || '1010',
        idempotencyKey,
        actorUid,
        actorEmail,
      });

      res.json(result);
    } catch (error: any) {
      const status = error instanceof DomainRuleError ? error.statusCode : 500;
      res.status(status).json({ error: error.message || 'Failed to settle invoice' });
    }
  });

  // 6. Ingest OFX/CSV Bank Statement Records
  app.post('/api/reconciliation/ingest', optionalAuth, async (req: AuthRequest, res) => {
    try {
      const actorUid = req.user?.uid || 'controller-session';
      const actorEmail = req.user?.email || 'controller@verityledger.co.mz';

      const result = await ingestBankStatementCommand({
        companyCode: req.body.companyCode || 'PRIMEWAY',
        bankAccountId: Number(req.body.bankAccountId),
        format: req.body.format || 'OFX',
        rawPayload: req.body.rawPayload || '',
        actorUid,
        actorEmail,
      });

      res.status(201).json(result);
    } catch (error: any) {
      const status = error instanceof DomainRuleError ? error.statusCode : 500;
      res.status(status).json({ error: error.message || 'Failed to ingest bank statement' });
    }
  });

  // 7. Confirm Bank Reconciliation Match
  app.post('/api/reconciliation/confirm', optionalAuth, async (req: AuthRequest, res) => {
    try {
      const actorUid = req.user?.uid || 'controller-session';
      const actorEmail = req.user?.email || 'controller@verityledger.co.mz';

      const result = await confirmBankReconciliationCommand({
        companyCode: req.body.companyCode || 'PRIMEWAY',
        bankStatementLineId: Number(req.body.bankStatementLineId),
        journalLineId: Number(req.body.journalLineId),
        confidence: Number(req.body.confidence || 100),
        reason: req.body.reason || 'Controller verified reconciliation match',
        actorUid,
        actorEmail,
      });

      res.json(result);
    } catch (error: any) {
      const status = error instanceof DomainRuleError ? error.statusCode : 500;
      res.status(status).json({ error: error.message || 'Failed to confirm reconciliation' });
    }
  });

  // 8. Accounting Period Lock / Unlock Control
  app.post('/api/periods/:periodCode/status', optionalAuth, async (req: AuthRequest, res) => {
    try {
      const actorUid = req.user?.uid || 'controller-session';
      const actorEmail = req.user?.email || 'controller@verityledger.co.mz';

      const result = await toggleAccountingPeriodCommand({
        companyCode: req.body.companyCode || 'PRIMEWAY',
        periodCode: req.params.periodCode,
        targetStatus: req.body.targetStatus,
        actorUid,
        actorEmail,
      });

      res.json({ period: result });
    } catch (error: any) {
      const status = error instanceof DomainRuleError ? error.statusCode : 500;
      res.status(status).json({ error: error.message || 'Failed to update accounting period' });
    }
  });

  // 9. Delete Individual Journal Entry
  app.delete('/api/journal-entries/:id', optionalAuth, async (req: AuthRequest, res) => {
    try {
      const result = await deleteJournalEntryCommand({
        companyCode: (req.query.company as string) || req.body?.companyCode,
        journalEntryId: Number(req.params.id),
      });
      res.json(result);
    } catch (error: any) {
      const status = error instanceof DomainRuleError ? error.statusCode : 500;
      res.status(status).json({ error: error.message || 'Failed to delete journal entry' });
    }
  });

  // 10. Delete Individual AP/AR Invoice
  app.delete('/api/invoices/:kind/:id', optionalAuth, async (req: AuthRequest, res) => {
    try {
      const kind = req.params.kind.toUpperCase() === 'AP' ? 'AP' : 'AR';
      const result = await deleteInvoiceCommand({
        companyCode: (req.query.company as string) || req.body?.companyCode,
        kind,
        invoiceId: Number(req.params.id),
      });
      res.json(result);
    } catch (error: any) {
      const status = error instanceof DomainRuleError ? error.statusCode : 500;
      res.status(status).json({ error: error.message || 'Failed to delete invoice' });
    }
  });

  // 11. Delete Individual Bank Statement Line
  app.delete('/api/reconciliation/lines/:id', optionalAuth, async (req: AuthRequest, res) => {
    try {
      const result = await deleteBankStatementLineCommand({
        companyCode: (req.query.company as string) || req.body?.companyCode,
        lineId: Number(req.params.id),
      });
      res.json(result);
    } catch (error: any) {
      const status = error instanceof DomainRuleError ? error.statusCode : 500;
      res.status(status).json({ error: error.message || 'Failed to delete bank statement line' });
    }
  });

  // 12. Reset All Transactional Data for Selected Company
  app.post('/api/erp/reset', optionalAuth, async (req: AuthRequest, res) => {
    try {
      const result = await resetCompanyDataCommand({
        companyCode: req.body?.companyCode || (req.query.company as string) || 'PRIMEWAY',
      });
      res.json(result);
    } catch (error: any) {
      const status = error instanceof DomainRuleError ? error.statusCode : 500;
      res.status(status).json({ error: error.message || 'Failed to reset company data' });
    }
  });

  // Vite middleware in development, static dist in production
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Verity Ledger Financial ERP Engine listening on http://localhost:${PORT}`);
  });
}

startServer();
