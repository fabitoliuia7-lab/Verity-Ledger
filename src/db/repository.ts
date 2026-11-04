import crypto from 'node:crypto';
import { eq, desc, asc, inArray, and } from 'drizzle-orm';
import { db } from './index.ts';
import {
  chartOfAccounts,
  costCenters,
  bankAccounts,
  accountingPeriods,
  idempotencyKeys,
  journalEntries,
  journalEntryLines,
  accountsPayable,
  accountsReceivable,
  bankStatementLines,
  auditLogs,
} from './schema.ts';
import {
  addMoney,
  subtractMoney,
  validateAndNormalizeJournalEntry,
  buildReversalLines,
  calculateInvoiceSettlement,
  matchBankStatementLines,
  parseBankStatementPayload,
  computeAuditChecksum,
  ProposedJournalLine,
} from '../lib/financial-engine.ts';
import { COMPANIES, CompanyCode } from '../types/erp.ts';

export class DomainRuleError extends Error {
  public readonly statusCode: number;
  constructor(message: string, statusCode: number = 400) {
    super(message);
    this.name = 'DomainRuleError';
    this.statusCode = statusCode;
  }
}

export function normalizeCompanyCode(input?: string): CompanyCode {
  if (input && input.toUpperCase() === 'EDUNOVA') return 'EDUNOVA';
  return 'PRIMEWAY';
}

let isSeeded = false;
let seedPromise: Promise<void> | null = null;

export async function ensureSeededData() {
  if (isSeeded) return;
  if (seedPromise) {
    await seedPromise;
    return;
  }

  seedPromise = (async () => {
    try {
      const existingAccounts = await db.select().from(chartOfAccounts).limit(1);
      if (existingAccounts.length > 0) {
        isSeeded = true;
        return;
      }

      await db.transaction(async (tx) => {
        const checkAgain = await tx.select().from(chartOfAccounts).limit(1);
        if (checkAgain.length > 0) return;

        // 1. Seed Chart of Accounts (PGC-NIRF Mozambique — Structural Only, Zero Balances)
        await tx.insert(chartOfAccounts).values([
          {
            code: '1010',
            companyCode: 'ALL',
            name: 'Millennium bim — Conta Operacional (MZN)',
            accountType: 'ASSET',
            normalBalance: 'DEBIT',
            cashFlowCategory: 'CASH',
            currency: 'MZN',
            isReconcilable: true,
          },
          {
            code: '1020',
            companyCode: 'ALL',
            name: 'Standard Bank Moçambique — Conta Operacional (MZN)',
            accountType: 'ASSET',
            normalBalance: 'DEBIT',
            cashFlowCategory: 'CASH',
            currency: 'MZN',
            isReconcilable: true,
          },
          {
            code: '1200',
            companyCode: 'ALL',
            name: 'Clientes — Conta Corrente (Accounts Receivable)',
            accountType: 'ASSET',
            normalBalance: 'DEBIT',
            cashFlowCategory: 'OPERATING',
            currency: 'MZN',
            isReconcilable: false,
          },
          {
            code: '1510',
            companyCode: 'ALL',
            name: 'Activos Fixos Tangíveis — Infraestrutura, Frotas & Equipamento',
            accountType: 'ASSET',
            normalBalance: 'DEBIT',
            cashFlowCategory: 'INVESTING',
            currency: 'MZN',
            isReconcilable: false,
          },
          {
            code: '2010',
            companyCode: 'ALL',
            name: 'Fornecedores — Conta Corrente (Accounts Payable)',
            accountType: 'LIABILITY',
            normalBalance: 'CREDIT',
            cashFlowCategory: 'OPERATING',
            currency: 'MZN',
            isReconcilable: false,
          },
          {
            code: '2500',
            companyCode: 'ALL',
            name: 'Financiamentos Bancários — Linha de Crédito Corporativa',
            accountType: 'LIABILITY',
            normalBalance: 'CREDIT',
            cashFlowCategory: 'FINANCING',
            currency: 'MZN',
            isReconcilable: false,
          },
          {
            code: '3010',
            companyCode: 'ALL',
            name: 'Capital Social & Reservas Estatutárias',
            accountType: 'EQUITY',
            normalBalance: 'CREDIT',
            cashFlowCategory: 'FINANCING',
            currency: 'MZN',
            isReconcilable: false,
          },
          {
            code: '4010',
            companyCode: 'ALL',
            name: 'Vendas e Prestação de Serviços Principais',
            accountType: 'REVENUE',
            normalBalance: 'CREDIT',
            cashFlowCategory: 'OPERATING',
            currency: 'MZN',
            isReconcilable: false,
          },
          {
            code: '4020',
            companyCode: 'ALL',
            name: 'Serviços Complementares, Consultoria & Projectos',
            accountType: 'REVENUE',
            normalBalance: 'CREDIT',
            cashFlowCategory: 'OPERATING',
            currency: 'MZN',
            isReconcilable: false,
          },
          {
            code: '4050',
            companyCode: 'ALL',
            name: 'Descontos de Pronto Pagamento Obtidos',
            accountType: 'REVENUE',
            normalBalance: 'CREDIT',
            cashFlowCategory: 'OPERATING',
            currency: 'MZN',
            isReconcilable: false,
          },
          {
            code: '4060',
            companyCode: 'ALL',
            name: 'Juros de Mora e Multas Obtidas de Clientes',
            accountType: 'REVENUE',
            normalBalance: 'CREDIT',
            cashFlowCategory: 'OPERATING',
            currency: 'MZN',
            isReconcilable: false,
          },
          {
            code: '5050',
            companyCode: 'ALL',
            name: 'Descontos de Pronto Pagamento Concedidos',
            accountType: 'EXPENSE',
            normalBalance: 'DEBIT',
            cashFlowCategory: 'OPERATING',
            currency: 'MZN',
            isReconcilable: false,
          },
          {
            code: '5100',
            companyCode: 'ALL',
            name: 'Fornecimentos e Serviços de Terceiros (Operacionais)',
            accountType: 'EXPENSE',
            normalBalance: 'DEBIT',
            cashFlowCategory: 'OPERATING',
            currency: 'MZN',
            isReconcilable: false,
          },
          {
            code: '5200',
            companyCode: 'ALL',
            name: 'Gastos com o Pessoal (Salários & INSS Moçambique)',
            accountType: 'EXPENSE',
            normalBalance: 'DEBIT',
            cashFlowCategory: 'OPERATING',
            currency: 'MZN',
            isReconcilable: false,
          },
          {
            code: '5300',
            companyCode: 'ALL',
            name: 'Encargos Financeiros, Multas & Auditoria Fiscal',
            accountType: 'EXPENSE',
            normalBalance: 'DEBIT',
            cashFlowCategory: 'OPERATING',
            currency: 'MZN',
            isReconcilable: false,
          },
        ]);

        // 2. Seed Cost Centers for Both Businesses (Primeway & Edunova)
        await tx.insert(costCenters).values([
          // Primeway Invest e Logística
          {
            code: 'CC-PW-100',
            companyCode: 'PRIMEWAY',
            name: 'Operações Logísticas & Transporte Corredor Maputo/Beira',
            department: 'Logística & Frota',
            budgetLimit: '15000000.0000',
            currency: 'MZN',
          },
          {
            code: 'CC-PW-200',
            companyCode: 'PRIMEWAY',
            name: 'Consultoria de Investimento & Despacho Aduaneiro',
            department: 'Investimento & Aduaneiro',
            budgetLimit: '10000000.0000',
            currency: 'MZN',
          },
          {
            code: 'CC-PW-300',
            companyCode: 'PRIMEWAY',
            name: 'Administração, Finanças & Conformidade Fiscal Primeway',
            department: 'Administração',
            budgetLimit: '6000000.0000',
            currency: 'MZN',
          },
          // Edunova Moçambique (Sistema Integrado de Gestão Escolar)
          {
            code: 'CC-ED-100',
            companyCode: 'EDUNOVA',
            name: 'Sistema Integrado de Gestão Escolar (Plataforma & Licenças SaaS)',
            department: 'Produto & Tecnologia Escolar',
            budgetLimit: '12000000.0000',
            currency: 'MZN',
          },
          {
            code: 'CC-ED-200',
            companyCode: 'EDUNOVA',
            name: 'Implementação Escolar, Formação & Suporte Pedagógico',
            department: 'Sucesso Escolar & Formação',
            budgetLimit: '8000000.0000',
            currency: 'MZN',
          },
          {
            code: 'CC-ED-300',
            companyCode: 'EDUNOVA',
            name: 'Administração, Finanças & Operações Edunova Moçambique',
            department: 'Administração',
            budgetLimit: '5000000.0000',
            currency: 'MZN',
          },
        ]);

        // 3. Seed Bank Accounts (Starting at 0.0000 MZN for Both Businesses)
        await tx.insert(bankAccounts).values([
          // Primeway Invest e Logística
          {
            companyCode: 'PRIMEWAY',
            accountNumber: 'BIM-PW-400928',
            bankName: 'Millennium bim — Primeway Invest e Logística',
            iban: 'MZ59000100000040092819457',
            currency: 'MZN',
            glAccountCode: '1010',
            currentBalance: '0.0000',
          },
          {
            companyCode: 'PRIMEWAY',
            accountNumber: 'SBM-PW-882019',
            bankName: 'Standard Bank Moçambique — Primeway Tesouraria',
            iban: 'MZ59000300000088201940211',
            currency: 'MZN',
            glAccountCode: '1020',
            currentBalance: '0.0000',
          },
          // Edunova Moçambique
          {
            companyCode: 'EDUNOVA',
            accountNumber: 'BIM-ED-510294',
            bankName: 'Millennium bim — Edunova Moçambique',
            iban: 'MZ59000100000051029488120',
            currency: 'MZN',
            glAccountCode: '1010',
            currentBalance: '0.0000',
          },
          {
            companyCode: 'EDUNOVA',
            accountNumber: 'SBM-ED-993012',
            bankName: 'Standard Bank Moçambique — Edunova Gestão Escolar',
            iban: 'MZ59000300000099301277409',
            currency: 'MZN',
            glAccountCode: '1020',
            currentBalance: '0.0000',
          },
        ]);

        // 4. Seed Open Fiscal Periods (No Transactions Seeded — System Starts Empty)
        await tx.insert(accountingPeriods).values([
          {
            periodCode: '2026-10',
            startDate: '2026-10-01',
            endDate: '2026-10-31',
            status: 'OPEN',
          },
          {
            periodCode: '2026-11',
            startDate: '2026-11-01',
            endDate: '2026-11-30',
            status: 'OPEN',
          },
          {
            periodCode: '2026-12',
            startDate: '2026-12-01',
            endDate: '2026-12-31',
            status: 'OPEN',
          },
        ]);
      });

      isSeeded = true;
    } catch (error) {
      seedPromise = null;
      console.error('Database seed initialization failed:', error);
      throw new Error('Failed to initialize financial ERP structure.', { cause: error });
    }
  })();

  await seedPromise;
}

function getContextualAccountName(code: string, defaultName: string, companyCode: CompanyCode): string {
  if (companyCode === 'PRIMEWAY') {
    if (code === '1010') return 'Millennium bim — Primeway Invest e Logística (MZN)';
    if (code === '1020') return 'Standard Bank Moçambique — Primeway Tesouraria (MZN)';
    if (code === '1510') return 'Activos Fixos Tangíveis — Frotas de Camiões & Armazéns';
    if (code === '4010') return 'Prestação de Serviços Logísticos & Transporte de Carga';
    if (code === '4020') return 'Consultoria de Investimento, Despacho & Manuseamento Portuário';
    if (code === '5100') return 'Fornecimentos e Serviços (Combustíveis, Manutenção de Frota & Portagens)';
  } else if (companyCode === 'EDUNOVA') {
    if (code === '1010') return 'Millennium bim — Edunova Moçambique (MZN)';
    if (code === '1020') return 'Standard Bank Moçambique — Edunova Gestão Escolar (MZN)';
    if (code === '1510') return 'Activos Fixos Tangíveis — Servidores, Equipamento & Mobiliário';
    if (code === '4010') return 'Licenciamento e Subscrições — Sistema Integrado de Gestão Escolar';
    if (code === '4020') return 'Implementação Escolar, Formação Pedagógica & Portais Académicos';
    if (code === '5100') return 'Fornecimentos e Serviços (Infraestrutura Cloud, Internet & Suporte Técnico)';
  }
  return defaultName;
}

export async function getErpSnapshot(rawCompanyCode?: string) {
  try {
    await ensureSeededData();
    const companyCode = normalizeCompanyCode(rawCompanyCode);

    const [
      allAccounts,
      centers,
      banks,
      periods,
      entries,
      payables,
      receivables,
      statementLines,
      audits,
    ] = await Promise.all([
      db.select().from(chartOfAccounts).orderBy(asc(chartOfAccounts.code)),
      db
        .select()
        .from(costCenters)
        .where(eq(costCenters.companyCode, companyCode))
        .orderBy(asc(costCenters.code)),
      db
        .select()
        .from(bankAccounts)
        .where(eq(bankAccounts.companyCode, companyCode))
        .orderBy(asc(bankAccounts.id)),
      db.select().from(accountingPeriods).orderBy(asc(accountingPeriods.periodCode)),
      db
        .select()
        .from(journalEntries)
        .where(eq(journalEntries.companyCode, companyCode))
        .orderBy(desc(journalEntries.id)),
      db
        .select()
        .from(accountsPayable)
        .where(eq(accountsPayable.companyCode, companyCode))
        .orderBy(desc(accountsPayable.id)),
      db
        .select()
        .from(accountsReceivable)
        .where(eq(accountsReceivable.companyCode, companyCode))
        .orderBy(desc(accountsReceivable.id)),
      db
        .select()
        .from(bankStatementLines)
        .where(eq(bankStatementLines.companyCode, companyCode))
        .orderBy(desc(bankStatementLines.id)),
      db
        .select()
        .from(auditLogs)
        .where(eq(auditLogs.companyCode, companyCode))
        .orderBy(desc(auditLogs.id))
        .limit(50),
    ]);

    const accounts = allAccounts
      .filter((a) => a.companyCode === 'ALL' || a.companyCode === companyCode)
      .map((a) => ({
        ...a,
        name:
          a.companyCode === 'ALL'
            ? getContextualAccountName(a.code, a.name, companyCode)
            : a.name,
      }));

    const entryIds = entries.map((e) => e.id);
    const lines =
      entryIds.length > 0
        ? await db
            .select()
            .from(journalEntryLines)
            .where(inArray(journalEntryLines.journalEntryId, entryIds))
            .orderBy(
              asc(journalEntryLines.journalEntryId),
              asc(journalEntryLines.lineNumber)
            )
        : [];

    const accountBalances: Record<
      string,
      { debitTotal: string; creditTotal: string; netBalance: string }
    > = {};

    for (const acc of accounts) {
      accountBalances[acc.code] = {
        debitTotal: '0.0000',
        creditTotal: '0.0000',
        netBalance: '0.0000',
      };
    }

    for (const l of lines) {
      const bal = accountBalances[l.accountCode];
      if (!bal) continue;
      bal.debitTotal = addMoney(bal.debitTotal, l.debitBase);
      bal.creditTotal = addMoney(bal.creditTotal, l.creditBase);
    }

    for (const acc of accounts) {
      const bal = accountBalances[acc.code];
      if (acc.normalBalance === 'DEBIT') {
        bal.netBalance = subtractMoney(bal.debitTotal, bal.creditTotal);
      } else {
        bal.netBalance = subtractMoney(bal.creditTotal, bal.debitTotal);
      }
    }

    const linesByEntryId = new Map<number, typeof lines>();
    for (const l of lines) {
      const arr = linesByEntryId.get(l.journalEntryId) || [];
      arr.push(l);
      linesByEntryId.set(l.journalEntryId, arr);
    }

    const enrichedEntries = entries.map((e) => ({
      ...e,
      lines: linesByEntryId.get(e.id) || [],
    }));

    const unreconciledCashLines = lines
      .filter((l) => (l.accountCode === '1010' || l.accountCode === '1020') && !l.reconciled)
      .map((l) => {
        const parentEntry = entries.find((e) => e.id === l.journalEntryId);
        return {
          journalLineId: l.id,
          journalEntryId: l.journalEntryId,
          entryNumber: parentEntry?.entryNumber || `JE-${l.journalEntryId}`,
          postingDate: parentEntry?.postingDate || '2026-11-03',
          referenceDoc: parentEntry?.referenceDoc || '',
          description: l.description,
          accountCode: l.accountCode,
          debitTx: l.debitTx,
          creditTx: l.creditTx,
          reconciled: l.reconciled,
        };
      });

    const unmatchedBankCandidates = statementLines
      .filter((s) => s.status === 'UNMATCHED')
      .map((s) => ({
        id: s.id,
        externalFitId: s.externalFitId,
        transactionDate: s.transactionDate,
        description: s.description,
        referenceCode: s.referenceCode,
        amount: s.amount,
        currency: s.currency,
      }));

    const autoMatches = matchBankStatementLines(unmatchedBankCandidates, unreconciledCashLines, 5);
    const matchByBankLineId = new Map(autoMatches.map((m) => [m.bankLineId, m]));

    const enrichedStatementLines = statementLines.map((s) => {
      const suggestion = matchByBankLineId.get(s.id);
      const matchedLineId = s.matchedJournalLineId || suggestion?.matchedJournalLineId || null;
      const matchedGlLine = matchedLineId ? lines.find((l) => l.id === matchedLineId) : null;
      const matchedGlEntry = matchedGlLine
        ? entries.find((e) => e.id === matchedGlLine.journalEntryId)
        : null;

      return {
        ...s,
        suggestedJournalLineId: suggestion?.matchedJournalLineId || null,
        suggestedConfidence: s.matchConfidence || suggestion?.confidence || 0,
        suggestedReason: s.matchReason || suggestion?.reason || null,
        matchedEntryNumber: matchedGlEntry?.entryNumber || null,
        matchedEntryDate: matchedGlEntry?.postingDate || null,
        matchedEntryRef: matchedGlEntry?.referenceDoc || null,
      };
    });

    return {
      company: COMPANIES[companyCode],
      accounts: accounts.map((a) => ({
        ...a,
        ...accountBalances[a.code],
      })),
      costCenters: centers,
      bankAccounts: banks,
      accountingPeriods: periods,
      journalEntries: enrichedEntries,
      accountsPayable: payables,
      accountsReceivable: receivables,
      bankStatementLines: enrichedStatementLines,
      auditLogs: audits,
    };
  } catch (error) {
    console.error('Database query failed in getErpSnapshot:', error);
    throw new Error('Failed to load financial ledger snapshot.', { cause: error });
  }
}

export async function createAccountCommand(params: {
  companyCode?: string;
  code: string;
  name: string;
  accountType: 'ASSET' | 'LIABILITY' | 'EQUITY' | 'REVENUE' | 'EXPENSE';
  cashFlowCategory?: string;
}) {
  await ensureSeededData();
  const companyCode = normalizeCompanyCode(params.companyCode);
  const cleanCode = params.code.trim();
  const cleanName = params.name.trim();

  if (!cleanCode || !cleanName) {
    throw new DomainRuleError('Account code and account name are required.', 400);
  }

  const normalBalance =
    params.accountType === 'ASSET' || params.accountType === 'EXPENSE' ? 'DEBIT' : 'CREDIT';

  const existing = await db
    .select()
    .from(chartOfAccounts)
    .where(eq(chartOfAccounts.code, cleanCode));
  if (existing.length > 0) {
    throw new DomainRuleError(`Account code ${cleanCode} already exists.`, 409);
  }

  const [inserted] = await db
    .insert(chartOfAccounts)
    .values({
      code: cleanCode,
      companyCode,
      name: cleanName,
      accountType: params.accountType,
      normalBalance,
      cashFlowCategory: params.cashFlowCategory || 'OPERATING',
      currency: 'MZN',
      isReconcilable: false,
      isActive: true,
    })
    .returning();

  return inserted;
}

async function ensureOpenPeriodInTx(tx: any, rawPeriodCode: string, fallbackDate?: string): Promise<string> {
  const periodCode =
    rawPeriodCode && /^\d{4}-\d{2}$/.test(rawPeriodCode.trim())
      ? rawPeriodCode.trim()
      : fallbackDate && fallbackDate.length >= 7
      ? fallbackDate.slice(0, 7)
      : '2026-11';

  const existing = await tx
    .select()
    .from(accountingPeriods)
    .where(eq(accountingPeriods.periodCode, periodCode))
    .for('update');

  if (existing.length === 0) {
    const [yearStr, monthStr] = periodCode.split('-');
    const year = Number(yearStr) || 2026;
    const month = Number(monthStr) || 11;
    const lastDay = new Date(year, month, 0).getDate();
    await tx
      .insert(accountingPeriods)
      .values({
        periodCode,
        startDate: `${periodCode}-01`,
        endDate: `${periodCode}-${String(lastDay).padStart(2, '0')}`,
        status: 'OPEN',
      })
      .onConflictDoNothing();
    return periodCode;
  }

  if (existing[0].status !== 'OPEN') {
    throw new DomainRuleError(
      `O período contabilístico ${periodCode} encontra-se fechado (${existing[0].status}). Reabra o período em Demonstrações Financeiras para lançar movimentos.`,
      409
    );
  }

  return periodCode;
}

export async function createJournalEntryCommand(params: {
  companyCode?: string;
  idempotencyKey: string;
  postingDate: string;
  periodCode: string;
  description: string;
  referenceDoc: string;
  sourceModule?: string;
  transactionCurrency: string;
  exchangeRate: string;
  lines: ProposedJournalLine[];
  actorUid: string;
  actorEmail: string;
}) {
  try {
    await ensureSeededData();
    const companyCode = normalizeCompanyCode(params.companyCode);
    const prefix = companyCode === 'EDUNOVA' ? 'ED' : 'PW';
    const postingDate = params.postingDate || '2026-11-03';

    const validated = validateAndNormalizeJournalEntry(
      params.lines,
      params.exchangeRate || '1.00000000'
    );
    if (!validated.valid) {
      throw new DomainRuleError(validated.error || 'Linhas de lançamento inválidas.', 400);
    }

    const requestHash = crypto
      .createHash('sha256')
      .update(
        JSON.stringify({
          companyCode,
          postingDate,
          lines: params.lines,
        })
      )
      .digest('hex');

    return await db.transaction(async (tx) => {
      if (params.idempotencyKey) {
        const existingIdem = await tx
          .select()
          .from(idempotencyKeys)
          .where(eq(idempotencyKeys.key, params.idempotencyKey))
          .for('update');

        if (existingIdem.length > 0) {
          return {
            idempotentReplay: true,
            ...JSON.parse(existingIdem[0].responsePayload),
          };
        }
      }

      const periodCode = await ensureOpenPeriodInTx(tx, params.periodCode, postingDate);

      const accountCodes = Array.from(new Set(validated.lines.map((l) => l.accountCode)));
      const foundAccounts = await tx
        .select()
        .from(chartOfAccounts)
        .where(inArray(chartOfAccounts.code, accountCodes));

      if (foundAccounts.length !== accountCodes.length) {
        throw new DomainRuleError('Uma ou mais contas seleccionadas não existem no Plano de Contas.', 400);
      }

      const allEntries = await tx
        .select({ id: journalEntries.id })
        .from(journalEntries)
        .orderBy(desc(journalEntries.id))
        .limit(1);
      const nextNum = (allEntries[0]?.id || 0) + 1;
      const entryNumber = `JE-${prefix}-${String(nextNum).padStart(4, '0')}`;

      const cleanDescription =
        (params.description || '').trim() ||
        validated.lines[0]?.description ||
        `Lançamento Contabilístico — ${COMPANIES[companyCode].shortName}`;
      const cleanRefDoc = (params.referenceDoc || '').trim() || `DOC-${prefix}-${String(nextNum).padStart(3, '0')}`;

      const [insertedHeader] = await tx
        .insert(journalEntries)
        .values({
          companyCode,
          entryNumber,
          postingDate,
          periodCode,
          description: cleanDescription,
          referenceDoc: cleanRefDoc,
          sourceModule: params.sourceModule || 'MANUAL_GL',
          status: 'POSTED',
          baseCurrency: 'MZN',
          transactionCurrency: params.transactionCurrency || 'MZN',
          exchangeRate: validated.exchangeRate,
          totalDebit: validated.totalDebitBase,
          totalCredit: validated.totalCreditBase,
          idempotencyKey: params.idempotencyKey || null,
          createdBy: params.actorEmail,
        })
        .returning();

      const insertedLines = [];
      for (const l of validated.lines) {
        const [lineRow] = await tx
          .insert(journalEntryLines)
          .values({
            journalEntryId: insertedHeader.id,
            lineNumber: l.lineNumber,
            accountCode: l.accountCode,
            costCenterCode: l.costCenterCode || null,
            description: l.description || cleanDescription,
            debitTx: l.debitTx,
            creditTx: l.creditTx,
            debitBase: l.debitBase,
            creditBase: l.creditBase,
            reconciled: false,
          })
          .returning();
        insertedLines.push(lineRow);

        const lockedBanks = await tx
          .select()
          .from(bankAccounts)
          .where(
            and(
              eq(bankAccounts.glAccountCode, l.accountCode),
              eq(bankAccounts.companyCode, companyCode)
            )
          )
          .for('update');

        if (lockedBanks.length > 0) {
          const bank = lockedBanks[0];
          const afterDebit = addMoney(bank.currentBalance, l.debitBase);
          const newBankBal = subtractMoney(afterDebit, l.creditBase);
          await tx
            .update(bankAccounts)
            .set({ currentBalance: newBankBal })
            .where(eq(bankAccounts.id, bank.id));
        }
      }

      const lastAudits = await tx
        .select()
        .from(auditLogs)
        .where(eq(auditLogs.companyCode, companyCode))
        .orderBy(desc(auditLogs.id))
        .limit(1);
      const prevChecksum = lastAudits[0]?.checksum || 'GENESIS';
      const newStateJson = JSON.stringify({
        companyCode,
        entryNumber,
        postingDate,
        totalDebitBase: validated.totalDebitBase,
        currency: 'MZN',
      });

      const checksum = computeAuditChecksum({
        entityTable: 'journal_entries',
        entityId: entryNumber,
        action: 'INSERT_JOURNAL',
        actorUid: params.actorUid,
        newState: newStateJson,
        previousChecksum: prevChecksum,
      });

      await tx.insert(auditLogs).values({
        companyCode,
        entityTable: 'journal_entries',
        entityId: entryNumber,
        action: 'INSERT_JOURNAL',
        actorUid: params.actorUid,
        actorEmail: params.actorEmail,
        idempotencyKey: params.idempotencyKey || null,
        newState: newStateJson,
        checksum,
      });

      const responsePayload = {
        entry: {
          ...insertedHeader,
          lines: insertedLines,
        },
      };

      if (params.idempotencyKey) {
        await tx.insert(idempotencyKeys).values({
          key: params.idempotencyKey,
          endpoint: 'POST /api/journal-entries',
          requestHash,
          responseStatus: 201,
          responsePayload: JSON.stringify(responsePayload),
        });
      }

      return {
        idempotentReplay: false,
        ...responsePayload,
      };
    });
  } catch (error) {
    if (error instanceof DomainRuleError) throw error;
    console.error('Database error in createJournalEntryCommand:', error);
    throw new Error('Failed to post journal transaction.', { cause: error });
  }
}

export async function reverseJournalEntryCommand(params: {
  companyCode?: string;
  journalEntryId: number;
  reversalDate: string;
  reversalPeriodCode: string;
  reason: string;
  idempotencyKey: string;
  actorUid: string;
  actorEmail: string;
}) {
  try {
    await ensureSeededData();

    return await db.transaction(async (tx) => {
      const existingEntries = await tx
        .select()
        .from(journalEntries)
        .where(eq(journalEntries.id, params.journalEntryId))
        .for('update');

      if (existingEntries.length === 0) {
        throw new DomainRuleError('Target journal entry not found.', 404);
      }

      const originalEntry = existingEntries[0];
      const companyCode = normalizeCompanyCode(originalEntry.companyCode);
      const prefix = companyCode === 'EDUNOVA' ? 'ED' : 'PW';

      if (originalEntry.status === 'REVERSED') {
        throw new DomainRuleError(
          `O lançamento ${originalEntry.entryNumber} já foi estornado anteriormente.`,
          409
        );
      }

      const reversalPeriodCode = await ensureOpenPeriodInTx(
        tx,
        params.reversalPeriodCode,
        params.reversalDate
      );

      const originalLines = await tx
        .select()
        .from(journalEntryLines)
        .where(eq(journalEntryLines.journalEntryId, originalEntry.id))
        .orderBy(asc(journalEntryLines.lineNumber));

      const reversalProposed = buildReversalLines(
        originalLines.map((l) => ({
          lineNumber: l.lineNumber,
          accountCode: l.accountCode,
          costCenterCode: l.costCenterCode,
          description: l.description,
          debitTx: l.debitTx,
          creditTx: l.creditTx,
          debitBase: l.debitBase,
          creditBase: l.creditBase,
        }))
      );

      const validatedReversal = validateAndNormalizeJournalEntry(
        reversalProposed,
        originalEntry.exchangeRate
      );

      const allEntries = await tx
        .select({ id: journalEntries.id })
        .from(journalEntries)
        .orderBy(desc(journalEntries.id))
        .limit(1);
      const nextNum = (allEntries[0]?.id || 0) + 1;
      const reversalEntryNumber = `JE-${prefix}-${String(nextNum).padStart(4, '0')}`;

      const [reversalHeader] = await tx
        .insert(journalEntries)
        .values({
          companyCode,
          entryNumber: reversalEntryNumber,
          postingDate: params.reversalDate,
          periodCode: reversalPeriodCode,
          description: `[ESTORNO / REVERSAL of ${originalEntry.entryNumber}] ${params.reason}`,
          referenceDoc: originalEntry.referenceDoc,
          sourceModule: 'REVERSAL',
          status: 'POSTED',
          baseCurrency: 'MZN',
          transactionCurrency: originalEntry.transactionCurrency,
          exchangeRate: originalEntry.exchangeRate,
          totalDebit: validatedReversal.totalDebitBase,
          totalCredit: validatedReversal.totalCreditBase,
          reversedFromId: originalEntry.id,
          idempotencyKey: params.idempotencyKey || null,
          createdBy: params.actorEmail,
        })
        .returning();

      for (const l of validatedReversal.lines) {
        await tx.insert(journalEntryLines).values({
          journalEntryId: reversalHeader.id,
          lineNumber: l.lineNumber,
          accountCode: l.accountCode,
          costCenterCode: l.costCenterCode,
          description: l.description,
          debitTx: l.debitTx,
          creditTx: l.creditTx,
          debitBase: l.debitBase,
          creditBase: l.creditBase,
          reconciled: false,
        });

        const lockedBanks = await tx
          .select()
          .from(bankAccounts)
          .where(
            and(
              eq(bankAccounts.glAccountCode, l.accountCode),
              eq(bankAccounts.companyCode, companyCode)
            )
          )
          .for('update');

        if (lockedBanks.length > 0) {
          const bank = lockedBanks[0];
          const afterDebit = addMoney(bank.currentBalance, l.debitBase);
          const newBankBal = subtractMoney(afterDebit, l.creditBase);
          await tx
            .update(bankAccounts)
            .set({ currentBalance: newBankBal })
            .where(eq(bankAccounts.id, bank.id));
        }
      }

      await tx
        .update(journalEntries)
        .set({
          status: 'REVERSED',
          reversalEntryId: reversalHeader.id,
        })
        .where(eq(journalEntries.id, originalEntry.id));

      const lastAudits = await tx
        .select()
        .from(auditLogs)
        .where(eq(auditLogs.companyCode, companyCode))
        .orderBy(desc(auditLogs.id))
        .limit(1);
      const prevChecksum = lastAudits[0]?.checksum || 'GENESIS';
      const newStateJson = JSON.stringify({
        companyCode,
        originalEntryNumber: originalEntry.entryNumber,
        reversalEntryNumber,
        reason: params.reason,
      });

      const checksum = computeAuditChecksum({
        entityTable: 'journal_entries',
        entityId: reversalEntryNumber,
        action: 'REVERSE_JOURNAL',
        actorUid: params.actorUid,
        newState: newStateJson,
        previousChecksum: prevChecksum,
      });

      await tx.insert(auditLogs).values({
        companyCode,
        entityTable: 'journal_entries',
        entityId: reversalEntryNumber,
        action: 'REVERSE_JOURNAL',
        actorUid: params.actorUid,
        actorEmail: params.actorEmail,
        idempotencyKey: params.idempotencyKey || null,
        previousState: JSON.stringify({ id: originalEntry.id, status: 'POSTED' }),
        newState: newStateJson,
        checksum,
      });

      return {
        originalEntryNumber: originalEntry.entryNumber,
        reversalEntry: reversalHeader,
      };
    });
  } catch (error) {
    if (error instanceof DomainRuleError) throw error;
    console.error('Database error in reverseJournalEntryCommand:', error);
    throw new Error('Failed to execute reversal entry.', { cause: error });
  }
}

export async function settleInvoiceCommand(params: {
  companyCode?: string;
  kind: 'AP' | 'AR';
  invoiceId: number;
  paymentDate: string;
  periodCode: string;
  settlementPrincipalAmount: string;
  bankGlAccountCode: string;
  idempotencyKey: string;
  actorUid: string;
  actorEmail: string;
}) {
  try {
    await ensureSeededData();

    return await db.transaction(async (tx) => {
      if (params.idempotencyKey) {
        const existingIdem = await tx
          .select()
          .from(idempotencyKeys)
          .where(eq(idempotencyKeys.key, params.idempotencyKey))
          .for('update');

        if (existingIdem.length > 0) {
          return {
            idempotentReplay: true,
            ...JSON.parse(existingIdem[0].responsePayload),
          };
        }
      }

      const periodCode = await ensureOpenPeriodInTx(tx, params.periodCode, params.paymentDate);

      let calcResult;
      let invoiceNumber = '';
      let exchangeRate = '1.00000000';
      let currency = 'MZN';
      let companyCode: CompanyCode = normalizeCompanyCode(params.companyCode);

      if (params.kind === 'AP') {
        const rows = await tx
          .select()
          .from(accountsPayable)
          .where(eq(accountsPayable.id, params.invoiceId))
          .for('update');

        if (rows.length === 0) throw new DomainRuleError('AP Invoice not found.', 404);
        const inv = rows[0];
        companyCode = normalizeCompanyCode(inv.companyCode);
        invoiceNumber = inv.invoiceNumber;
        exchangeRate = inv.exchangeRate;
        currency = inv.currency;

        try {
          calcResult = calculateInvoiceSettlement({
            kind: 'AP',
            invoiceNumber: inv.invoiceNumber,
            originalAmount: inv.originalAmount,
            alreadySettledAmount: inv.paidAmount,
            settlementPrincipalAmount: params.settlementPrincipalAmount,
            paymentDate: params.paymentDate,
            dueDate: inv.dueDate,
            earlyDiscountDate: inv.earlyDiscountDate,
            earlyDiscountRate: inv.earlyDiscountRate,
            overduePenaltyRate: inv.overduePenaltyRate,
            dailyInterestRate: inv.dailyInterestRate,
            exchangeRate: inv.exchangeRate,
            bankGlAccountCode: params.bankGlAccountCode,
            controlGlAccountCode: '2010',
            discountGlAccountCode: '4050',
            penaltyGlAccountCode: '5300',
            costCenterCode: inv.costCenterCode,
          });
        } catch (err: any) {
          throw new DomainRuleError(err.message || 'Settlement validation error', 400);
        }
      } else {
        const rows = await tx
          .select()
          .from(accountsReceivable)
          .where(eq(accountsReceivable.id, params.invoiceId))
          .for('update');

        if (rows.length === 0) throw new DomainRuleError('AR Invoice not found.', 404);
        const inv = rows[0];
        companyCode = normalizeCompanyCode(inv.companyCode);
        invoiceNumber = inv.invoiceNumber;
        exchangeRate = inv.exchangeRate;
        currency = inv.currency;

        try {
          calcResult = calculateInvoiceSettlement({
            kind: 'AR',
            invoiceNumber: inv.invoiceNumber,
            originalAmount: inv.originalAmount,
            alreadySettledAmount: inv.receivedAmount,
            settlementPrincipalAmount: params.settlementPrincipalAmount,
            paymentDate: params.paymentDate,
            dueDate: inv.dueDate,
            earlyDiscountDate: inv.earlyDiscountDate,
            earlyDiscountRate: inv.earlyDiscountRate,
            overduePenaltyRate: inv.overduePenaltyRate,
            dailyInterestRate: inv.dailyInterestRate,
            exchangeRate: inv.exchangeRate,
            bankGlAccountCode: params.bankGlAccountCode,
            controlGlAccountCode: '1200',
            discountGlAccountCode: '5050',
            penaltyGlAccountCode: '4060',
            costCenterCode: inv.costCenterCode,
          });
        } catch (err: any) {
          throw new DomainRuleError(err.message || 'Settlement validation error', 400);
        }
      }

      const prefix = companyCode === 'EDUNOVA' ? 'ED' : 'PW';
      const validatedJE = validateAndNormalizeJournalEntry(calcResult.journalLines, exchangeRate);
      if (!validatedJE.valid) {
        throw new DomainRuleError(validatedJE.error || 'Generated settlement journal is unbalanced.', 500);
      }

      const allEntries = await tx
        .select({ id: journalEntries.id })
        .from(journalEntries)
        .orderBy(desc(journalEntries.id))
        .limit(1);
      const nextNum = (allEntries[0]?.id || 0) + 1;
      const entryNumber = `JE-${prefix}-${String(nextNum).padStart(4, '0')}`;

      const [insertedHeader] = await tx
        .insert(journalEntries)
        .values({
          companyCode,
          entryNumber,
          postingDate: params.paymentDate,
          periodCode,
          description: `Liquidação de Factura ${params.kind} (${calcResult.newStatus}) — ${invoiceNumber}`,
          referenceDoc: invoiceNumber,
          sourceModule: params.kind === 'AP' ? 'AP_SETTLEMENT' : 'AR_SETTLEMENT',
          status: 'POSTED',
          baseCurrency: 'MZN',
          transactionCurrency: currency,
          exchangeRate: validatedJE.exchangeRate,
          totalDebit: validatedJE.totalDebitBase,
          totalCredit: validatedJE.totalCreditBase,
          idempotencyKey: params.idempotencyKey || null,
          createdBy: params.actorEmail,
        })
        .returning();

      for (const l of validatedJE.lines) {
        await tx.insert(journalEntryLines).values({
          journalEntryId: insertedHeader.id,
          lineNumber: l.lineNumber,
          accountCode: l.accountCode,
          costCenterCode: l.costCenterCode,
          description: l.description,
          debitTx: l.debitTx,
          creditTx: l.creditTx,
          debitBase: l.debitBase,
          creditBase: l.creditBase,
          reconciled: false,
        });

        const lockedBanks = await tx
          .select()
          .from(bankAccounts)
          .where(
            and(
              eq(bankAccounts.glAccountCode, l.accountCode),
              eq(bankAccounts.companyCode, companyCode)
            )
          )
          .for('update');

        if (lockedBanks.length > 0) {
          const bank = lockedBanks[0];
          const afterDebit = addMoney(bank.currentBalance, l.debitBase);
          const newBankBal = subtractMoney(afterDebit, l.creditBase);
          await tx
            .update(bankAccounts)
            .set({ currentBalance: newBankBal })
            .where(eq(bankAccounts.id, bank.id));
        }
      }

      if (params.kind === 'AP') {
        const [inv] = await tx
          .select()
          .from(accountsPayable)
          .where(eq(accountsPayable.id, params.invoiceId));
        await tx
          .update(accountsPayable)
          .set({
            paidAmount: addMoney(inv.paidAmount, calcResult.principalSettled),
            discountTaken: addMoney(inv.discountTaken, calcResult.discountAmount),
            penaltyApplied: addMoney(inv.penaltyApplied, calcResult.totalLateCharge),
            status: calcResult.newStatus,
            lastSettlementEntryId: insertedHeader.id,
          })
          .where(eq(accountsPayable.id, params.invoiceId));
      } else {
        const [inv] = await tx
          .select()
          .from(accountsReceivable)
          .where(eq(accountsReceivable.id, params.invoiceId));
        await tx
          .update(accountsReceivable)
          .set({
            receivedAmount: addMoney(inv.receivedAmount, calcResult.principalSettled),
            discountGiven: addMoney(inv.discountGiven, calcResult.discountAmount),
            penaltyCharged: addMoney(inv.penaltyCharged, calcResult.totalLateCharge),
            status: calcResult.newStatus,
            lastSettlementEntryId: insertedHeader.id,
          })
          .where(eq(accountsReceivable.id, params.invoiceId));
      }

      const lastAudits = await tx
        .select()
        .from(auditLogs)
        .where(eq(auditLogs.companyCode, companyCode))
        .orderBy(desc(auditLogs.id))
        .limit(1);
      const prevChecksum = lastAudits[0]?.checksum || 'GENESIS';
      const newStateJson = JSON.stringify({
        companyCode,
        invoiceNumber,
        principalSettled: calcResult.principalSettled,
        discountAmount: calcResult.discountAmount,
        totalLateCharge: calcResult.totalLateCharge,
        netCashAmount: calcResult.netCashAmount,
        newStatus: calcResult.newStatus,
        journalEntryNumber: entryNumber,
      });

      const checksum = computeAuditChecksum({
        entityTable: params.kind === 'AP' ? 'accounts_payable' : 'accounts_receivable',
        entityId: invoiceNumber,
        action: params.kind === 'AP' ? 'SETTLE_AP' : 'SETTLE_AR',
        actorUid: params.actorUid,
        newState: newStateJson,
        previousChecksum: prevChecksum,
      });

      await tx.insert(auditLogs).values({
        companyCode,
        entityTable: params.kind === 'AP' ? 'accounts_payable' : 'accounts_receivable',
        entityId: invoiceNumber,
        action: params.kind === 'AP' ? 'SETTLE_AP' : 'SETTLE_AR',
        actorUid: params.actorUid,
        actorEmail: params.actorEmail,
        idempotencyKey: params.idempotencyKey || null,
        newState: newStateJson,
        checksum,
      });

      const responsePayload = {
        calculation: calcResult,
        journalEntryNumber: entryNumber,
      };

      if (params.idempotencyKey) {
        await tx.insert(idempotencyKeys).values({
          key: params.idempotencyKey,
          endpoint: 'POST /api/invoices/settle',
          requestHash: checksum,
          responseStatus: 200,
          responsePayload: JSON.stringify(responsePayload),
        });
      }

      return {
        idempotentReplay: false,
        ...responsePayload,
      };
    });
  } catch (error) {
    if (error instanceof DomainRuleError) throw error;
    console.error('Database error in settleInvoiceCommand:', error);
    throw new Error('Failed to execute invoice settlement transaction.', { cause: error });
  }
}

export async function createInvoiceCommand(params: {
  companyCode?: string;
  kind: 'AP' | 'AR';
  invoiceNumber: string;
  counterpartyName: string;
  costCenterCode: string;
  glAccountCode: string;
  issueDate: string;
  periodCode: string;
  dueDate: string;
  earlyDiscountDate?: string;
  earlyDiscountRate: string;
  overduePenaltyRate: string;
  dailyInterestRate: string;
  currency: string;
  exchangeRate: string;
  originalAmount: string;
  actorUid: string;
  actorEmail: string;
}) {
  try {
    await ensureSeededData();
    const companyCode = normalizeCompanyCode(params.companyCode);
    const prefix = companyCode === 'EDUNOVA' ? 'ED' : 'PW';

    // Ensure unique invoice number even if user keeps default number
    let finalInvoiceNumber = (params.invoiceNumber || '').trim();
    if (!finalInvoiceNumber) {
      finalInvoiceNumber = `FACT-${prefix}-${params.kind}-${Date.now().toString().slice(-4)}`;
    } else {
      const existingAp = await db
        .select({ id: accountsPayable.id })
        .from(accountsPayable)
        .where(eq(accountsPayable.invoiceNumber, finalInvoiceNumber));
      const existingAr = await db
        .select({ id: accountsReceivable.id })
        .from(accountsReceivable)
        .where(eq(accountsReceivable.invoiceNumber, finalInvoiceNumber));

      if (existingAp.length > 0 || existingAr.length > 0) {
        finalInvoiceNumber = `${finalInvoiceNumber}-${Date.now().toString().slice(-4)}`;
      }
    }

    const cleanCounterparty =
      (params.counterpartyName || '').trim() ||
      (params.kind === 'AR' ? 'Cliente Corporativo' : 'Fornecedor Corporativo');

    const lines: ProposedJournalLine[] =
      params.kind === 'AP'
        ? [
            {
              accountCode: params.glAccountCode || '5100',
              costCenterCode: params.costCenterCode || null,
              description: `Factura de Fornecedor — ${cleanCounterparty}`,
              debitTx: params.originalAmount,
              creditTx: '0.0000',
            },
            {
              accountCode: '2010',
              costCenterCode: params.costCenterCode || null,
              description: `Fornecedores Conta Corrente — ${finalInvoiceNumber}`,
              debitTx: '0.0000',
              creditTx: params.originalAmount,
            },
          ]
        : [
            {
              accountCode: '1200',
              costCenterCode: params.costCenterCode || null,
              description: `Clientes Conta Corrente — ${finalInvoiceNumber}`,
              debitTx: params.originalAmount,
              creditTx: '0.0000',
            },
            {
              accountCode: params.glAccountCode || '4010',
              costCenterCode: params.costCenterCode || null,
              description: `Facturação de Serviços — ${cleanCounterparty}`,
              debitTx: '0.0000',
              creditTx: params.originalAmount,
            },
          ];

    const issueDate = params.issueDate || '2026-11-03';
    const periodCode = params.periodCode || issueDate.slice(0, 7);

    const jeResult = await createJournalEntryCommand({
      companyCode,
      idempotencyKey: `idem-inv-${companyCode}-${finalInvoiceNumber}-${Date.now()}`,
      postingDate: issueDate,
      periodCode,
      description: `Registo de Factura ${params.kind} — ${cleanCounterparty} (${finalInvoiceNumber})`,
      referenceDoc: finalInvoiceNumber,
      sourceModule: 'INVOICE_ACCRUAL',
      transactionCurrency: params.currency || 'MZN',
      exchangeRate: params.exchangeRate || '1.00000000',
      lines,
      actorUid: params.actorUid,
      actorEmail: params.actorEmail,
    });

    const normalizedOriginalAmount = jeResult.entry.totalDebit;

    if (params.kind === 'AP') {
      const [inv] = await db
        .insert(accountsPayable)
        .values({
          companyCode,
          invoiceNumber: finalInvoiceNumber,
          vendorName: cleanCounterparty,
          costCenterCode: params.costCenterCode,
          expenseAccountCode: params.glAccountCode || '5100',
          issueDate,
          dueDate: params.dueDate || '2026-11-30',
          earlyDiscountDate: params.earlyDiscountDate || null,
          earlyDiscountRate: params.earlyDiscountRate || '0.0200',
          overduePenaltyRate: params.overduePenaltyRate || '0.0200',
          dailyInterestRate: params.dailyInterestRate || '0.000333',
          currency: params.currency || 'MZN',
          exchangeRate: params.exchangeRate || '1.00000000',
          originalAmount: normalizedOriginalAmount,
          paidAmount: '0.0000',
          status: 'OPEN',
          accrualJournalEntryId: jeResult.entry.id,
        })
        .returning();
      return { invoice: inv, accrualEntry: jeResult.entry };
    } else {
      const [inv] = await db
        .insert(accountsReceivable)
        .values({
          companyCode,
          invoiceNumber: finalInvoiceNumber,
          customerName: cleanCounterparty,
          costCenterCode: params.costCenterCode,
          revenueAccountCode: params.glAccountCode || '4010',
          issueDate,
          dueDate: params.dueDate || '2026-11-30',
          earlyDiscountDate: params.earlyDiscountDate || null,
          earlyDiscountRate: params.earlyDiscountRate || '0.0200',
          overduePenaltyRate: params.overduePenaltyRate || '0.0200',
          dailyInterestRate: params.dailyInterestRate || '0.000333',
          currency: params.currency || 'MZN',
          exchangeRate: params.exchangeRate || '1.00000000',
          originalAmount: normalizedOriginalAmount,
          receivedAmount: '0.0000',
          status: 'OPEN',
          accrualJournalEntryId: jeResult.entry.id,
        })
        .returning();
      return { invoice: inv, accrualEntry: jeResult.entry };
    }
  } catch (error) {
    if (error instanceof DomainRuleError) throw error;
    console.error('Database error in createInvoiceCommand:', error);
    throw new Error('Failed to create invoice and accrual journal entry.', { cause: error });
  }
}

export async function ingestBankStatementCommand(params: {
  companyCode?: string;
  bankAccountId: number;
  format: 'OFX' | 'CSV';
  rawPayload: string;
  actorUid: string;
  actorEmail: string;
}) {
  try {
    await ensureSeededData();
    const banks = await db
      .select()
      .from(bankAccounts)
      .where(eq(bankAccounts.id, params.bankAccountId));

    if (banks.length === 0) {
      throw new DomainRuleError('Target bank account not found.', 404);
    }

    const bank = banks[0];
    const companyCode = normalizeCompanyCode(bank.companyCode || params.companyCode);

    const parsed = parseBankStatementPayload(
      params.rawPayload,
      params.format,
      bank.currency
    );
    if (parsed.length === 0) {
      throw new DomainRuleError('No valid bank statement records found in payload.', 400);
    }

    const inserted = [];
    for (const item of parsed) {
      const [row] = await db
        .insert(bankStatementLines)
        .values({
          companyCode,
          bankAccountId: params.bankAccountId,
          externalFitId: item.externalFitId,
          transactionDate: item.transactionDate,
          description: item.description,
          referenceCode: item.referenceCode || null,
          amount: item.amount,
          currency: item.currency,
          status: 'UNMATCHED',
        })
        .onConflictDoNothing()
        .returning();
      if (row) inserted.push(row);
    }

    return { importedCount: inserted.length, items: inserted };
  } catch (error) {
    if (error instanceof DomainRuleError) throw error;
    console.error('Database error in ingestBankStatementCommand:', error);
    throw new Error('Failed to ingest bank statement records.', { cause: error });
  }
}

export async function confirmBankReconciliationCommand(params: {
  companyCode?: string;
  bankStatementLineId: number;
  journalLineId: number;
  confidence: number;
  reason: string;
  actorUid: string;
  actorEmail: string;
}) {
  try {
    await ensureSeededData();

    return await db.transaction(async (tx) => {
      const bRows = await tx
        .select()
        .from(bankStatementLines)
        .where(eq(bankStatementLines.id, params.bankStatementLineId))
        .for('update');

      if (bRows.length === 0) {
        throw new DomainRuleError('Bank statement line not found.', 404);
      }

      const companyCode = normalizeCompanyCode(bRows[0].companyCode || params.companyCode);

      const lRows = await tx
        .select()
        .from(journalEntryLines)
        .where(eq(journalEntryLines.id, params.journalLineId))
        .for('update');

      if (lRows.length === 0) {
        throw new DomainRuleError('Journal entry line not found.', 404);
      }

      await tx
        .update(bankStatementLines)
        .set({
          status: 'RECONCILED',
          matchedJournalLineId: params.journalLineId,
          matchConfidence: params.confidence,
          matchReason: params.reason,
        })
        .where(eq(bankStatementLines.id, params.bankStatementLineId));

      await tx
        .update(journalEntryLines)
        .set({
          reconciled: true,
          bankStatementLineId: params.bankStatementLineId,
        })
        .where(eq(journalEntryLines.id, params.journalLineId));

      await tx
        .update(bankAccounts)
        .set({ lastReconciledAt: new Date() })
        .where(eq(bankAccounts.id, bRows[0].bankAccountId));

      const lastAudits = await tx
        .select()
        .from(auditLogs)
        .where(eq(auditLogs.companyCode, companyCode))
        .orderBy(desc(auditLogs.id))
        .limit(1);
      const prevChecksum = lastAudits[0]?.checksum || 'GENESIS';
      const newStateJson = JSON.stringify({
        companyCode,
        bankStatementLineId: params.bankStatementLineId,
        externalFitId: bRows[0].externalFitId,
        journalLineId: params.journalLineId,
        confidence: params.confidence,
      });

      const checksum = computeAuditChecksum({
        entityTable: 'bank_statement_lines',
        entityId: bRows[0].externalFitId,
        action: 'RECONCILE_BANK',
        actorUid: params.actorUid,
        newState: newStateJson,
        previousChecksum: prevChecksum,
      });

      await tx.insert(auditLogs).values({
        companyCode,
        entityTable: 'bank_statement_lines',
        entityId: bRows[0].externalFitId,
        action: 'RECONCILE_BANK',
        actorUid: params.actorUid,
        actorEmail: params.actorEmail,
        newState: newStateJson,
        checksum,
      });

      return { reconciled: true };
    });
  } catch (error) {
    if (error instanceof DomainRuleError) throw error;
    console.error('Database error in confirmBankReconciliationCommand:', error);
    throw new Error('Failed to reconcile bank statement line.', { cause: error });
  }
}

export async function toggleAccountingPeriodCommand(params: {
  companyCode?: string;
  periodCode: string;
  targetStatus: 'OPEN' | 'LOCKED';
  actorUid: string;
  actorEmail: string;
}) {
  try {
    await ensureSeededData();
    const companyCode = normalizeCompanyCode(params.companyCode);

    return await db.transaction(async (tx) => {
      const periods = await tx
        .select()
        .from(accountingPeriods)
        .where(eq(accountingPeriods.periodCode, params.periodCode))
        .for('update');

      if (periods.length === 0) {
        throw new DomainRuleError(`Fiscal period ${params.periodCode} not found.`, 404);
      }

      const closingChecksum = crypto
        .createHash('sha256')
        .update(`${params.periodCode}|${params.targetStatus}|${Date.now()}`)
        .digest('hex');

      const [updated] = await tx
        .update(accountingPeriods)
        .set({
          status: params.targetStatus,
          closedBy: params.targetStatus === 'LOCKED' ? params.actorEmail : null,
          closedAt: params.targetStatus === 'LOCKED' ? new Date() : null,
          closingChecksum: params.targetStatus === 'LOCKED' ? closingChecksum : null,
        })
        .where(eq(accountingPeriods.periodCode, params.periodCode))
        .returning();

      const lastAudits = await tx
        .select()
        .from(auditLogs)
        .where(eq(auditLogs.companyCode, companyCode))
        .orderBy(desc(auditLogs.id))
        .limit(1);
      const prevChecksum = lastAudits[0]?.checksum || 'GENESIS';
      const newStateJson = JSON.stringify({
        companyCode,
        periodCode: params.periodCode,
        status: params.targetStatus,
        closingChecksum,
      });

      const checksum = computeAuditChecksum({
        entityTable: 'accounting_periods',
        entityId: params.periodCode,
        action: 'CLOSE_PERIOD',
        actorUid: params.actorUid,
        newState: newStateJson,
        previousChecksum: prevChecksum,
      });

      await tx.insert(auditLogs).values({
        companyCode,
        entityTable: 'accounting_periods',
        entityId: params.periodCode,
        action: 'CLOSE_PERIOD',
        actorUid: params.actorUid,
        actorEmail: params.actorEmail,
        newState: newStateJson,
        checksum,
      });

      return updated;
    });
  } catch (error) {
    if (error instanceof DomainRuleError) throw error;
    console.error('Database error in toggleAccountingPeriodCommand:', error);
    throw new Error('Failed to update accounting period lock.', { cause: error });
  }
}

export async function generateFinancialReports(
  preloadedSnapshot?: Awaited<ReturnType<typeof getErpSnapshot>>
) {
  try {
    const snapshot = preloadedSnapshot || (await getErpSnapshot('PRIMEWAY'));
    const accountMap = new Map(snapshot.accounts.map((a) => [a.code, a]));

    const cashEntryIds = new Set<number>();
    for (const je of snapshot.journalEntries) {
      if (je.lines.some((l) => l.accountCode === '1010' || l.accountCode === '1020')) {
        cashEntryIds.add(je.id);
      }
    }

    const computeIncomeStatement = (basis: 'ACCRUAL' | 'CASH') => {
      const revenueItems: Array<{ code: string; name: string; amount: string }> = [];
      const expenseItems: Array<{ code: string; name: string; amount: string }> = [];
      let totalRevenue = '0.0000';
      let totalExpense = '0.0000';

      for (const acc of snapshot.accounts) {
        if (acc.accountType !== 'REVENUE' && acc.accountType !== 'EXPENSE') continue;
        let debitSum = '0.0000';
        let creditSum = '0.0000';

        for (const je of snapshot.journalEntries) {
          if (basis === 'CASH' && !cashEntryIds.has(je.id)) {
            continue;
          }
          for (const l of je.lines) {
            if (l.accountCode === acc.code) {
              debitSum = addMoney(debitSum, l.debitBase);
              creditSum = addMoney(creditSum, l.creditBase);
            }
          }
        }

        if (acc.accountType === 'REVENUE') {
          const netRev = subtractMoney(creditSum, debitSum);
          revenueItems.push({ code: acc.code, name: acc.name, amount: netRev });
          totalRevenue = addMoney(totalRevenue, netRev);
        } else {
          const netExp = subtractMoney(debitSum, creditSum);
          expenseItems.push({ code: acc.code, name: acc.name, amount: netExp });
          totalExpense = addMoney(totalExpense, netExp);
        }
      }

      const netIncome = subtractMoney(totalRevenue, totalExpense);
      return {
        basis,
        revenueItems,
        expenseItems,
        totalRevenue,
        totalExpense,
        netIncome,
      };
    };

    let operatingInflows = '0.0000';
    let operatingOutflows = '0.0000';
    let investingCashFlow = '0.0000';
    let financingCashFlow = '0.0000';

    for (const je of snapshot.journalEntries) {
      const cashLines = je.lines.filter(
        (l) => l.accountCode === '1010' || l.accountCode === '1020'
      );
      const nonCashLines = je.lines.filter(
        (l) => l.accountCode !== '1010' && l.accountCode !== '1020'
      );
      if (cashLines.length === 0) continue;

      let netCashEffect = '0.0000';
      for (const cl of cashLines) {
        netCashEffect = addMoney(netCashEffect, subtractMoney(cl.debitBase, cl.creditBase));
      }

      const primaryCounterAccount = nonCashLines[0]
        ? accountMap.get(nonCashLines[0].accountCode)
        : undefined;
      const category = primaryCounterAccount?.cashFlowCategory || 'OPERATING';

      if (category === 'FINANCING') {
        financingCashFlow = addMoney(financingCashFlow, netCashEffect);
      } else if (category === 'INVESTING') {
        investingCashFlow = addMoney(investingCashFlow, netCashEffect);
      } else {
        if (netCashEffect.startsWith('-')) {
          operatingOutflows = addMoney(operatingOutflows, netCashEffect.slice(1));
        } else {
          operatingInflows = addMoney(operatingInflows, netCashEffect);
        }
      }
    }

    const netOperatingCashFlow = subtractMoney(operatingInflows, operatingOutflows);
    const totalEndingCash = addMoney(
      addMoney(netOperatingCashFlow, investingCashFlow),
      financingCashFlow
    );

    let projectedArInflows = '0.0000';
    for (const ar of snapshot.accountsReceivable) {
      if (ar.status !== 'PAID' && ar.status !== 'CANCELLED') {
        const openBal = subtractMoney(ar.originalAmount, ar.receivedAmount);
        projectedArInflows = addMoney(projectedArInflows, openBal);
      }
    }

    let projectedApOutflows = '0.0000';
    for (const ap of snapshot.accountsPayable) {
      if (ap.status !== 'PAID' && ap.status !== 'CANCELLED') {
        const openBal = subtractMoney(ap.originalAmount, ap.paidAmount);
        projectedApOutflows = addMoney(projectedApOutflows, openBal);
      }
    }

    const projectedNetCashPosition = subtractMoney(
      addMoney(totalEndingCash, projectedArInflows),
      projectedApOutflows
    );

    return {
      accrualIncomeStatement: computeIncomeStatement('ACCRUAL'),
      cashIncomeStatement: computeIncomeStatement('CASH'),
      cashFlowStatement: {
        operatingInflows,
        operatingOutflows,
        netOperatingCashFlow,
        investingCashFlow,
        financingCashFlow,
        totalEndingCash,
      },
      cashFlowForecast: {
        currentCashBase: totalEndingCash,
        projectedArInflows,
        projectedApOutflows,
        projectedNetCashPosition,
      },
    };
  } catch (error) {
    console.error('Database error in generateFinancialReports:', error);
    throw new Error('Failed to generate financial statements.', { cause: error });
  }
}

async function syncBankBalancesInTx(tx: any, companyCode: CompanyCode) {
  const banks = await tx
    .select()
    .from(bankAccounts)
    .where(eq(bankAccounts.companyCode, companyCode));

  const entries = await tx
    .select({ id: journalEntries.id })
    .from(journalEntries)
    .where(eq(journalEntries.companyCode, companyCode));

  const entryIds = entries.map((e: { id: number }) => e.id);
  const lines =
    entryIds.length > 0
      ? await tx
          .select()
          .from(journalEntryLines)
          .where(inArray(journalEntryLines.journalEntryId, entryIds))
      : [];

  for (const bank of banks) {
    let bal = '0.0000';
    for (const l of lines) {
      if (l.accountCode === bank.glAccountCode) {
        bal = addMoney(bal, subtractMoney(l.debitBase, l.creditBase));
      }
    }
    await tx
      .update(bankAccounts)
      .set({ currentBalance: bal })
      .where(eq(bankAccounts.id, bank.id));
  }
}

export async function deleteJournalEntryCommand(params: {
  companyCode?: string;
  journalEntryId: number;
}) {
  const companyCode = normalizeCompanyCode(params.companyCode);
  return await db.transaction(async (tx) => {
    const existing = await tx
      .select()
      .from(journalEntries)
      .where(eq(journalEntries.id, params.journalEntryId));

    if (existing.length === 0) {
      throw new DomainRuleError('Lançamento não encontrado.', 404);
    }

    const entry = existing[0];
    // Unlink any invoices referencing this journal entry
    if (entry.referenceDoc) {
      await tx
        .delete(accountsPayable)
        .where(eq(accountsPayable.invoiceNumber, entry.referenceDoc));
      await tx
        .delete(accountsReceivable)
        .where(eq(accountsReceivable.invoiceNumber, entry.referenceDoc));
    }

    await tx
      .delete(journalEntryLines)
      .where(eq(journalEntryLines.journalEntryId, params.journalEntryId));
    await tx
      .delete(journalEntries)
      .where(eq(journalEntries.id, params.journalEntryId));
    await tx
      .delete(auditLogs)
      .where(eq(auditLogs.entityId, entry.entryNumber));

    await syncBankBalancesInTx(tx, normalizeCompanyCode(entry.companyCode || companyCode));
    return { deletedId: params.journalEntryId };
  });
}

export async function deleteInvoiceCommand(params: {
  companyCode?: string;
  kind: 'AP' | 'AR';
  invoiceId: number;
}) {
  const companyCode = normalizeCompanyCode(params.companyCode);
  return await db.transaction(async (tx) => {
    let invNumber = '';
    if (params.kind === 'AP') {
      const rows = await tx
        .select()
        .from(accountsPayable)
        .where(eq(accountsPayable.id, params.invoiceId));
      if (rows.length === 0) throw new DomainRuleError('Factura AP não encontrada.', 404);
      invNumber = rows[0].invoiceNumber;
      await tx.delete(accountsPayable).where(eq(accountsPayable.id, params.invoiceId));
    } else {
      const rows = await tx
        .select()
        .from(accountsReceivable)
        .where(eq(accountsReceivable.id, params.invoiceId));
      if (rows.length === 0) throw new DomainRuleError('Factura AR não encontrada.', 404);
      invNumber = rows[0].invoiceNumber;
      await tx.delete(accountsReceivable).where(eq(accountsReceivable.id, params.invoiceId));
    }

    if (invNumber) {
      const linkedEntries = await tx
        .select({ id: journalEntries.id, entryNumber: journalEntries.entryNumber })
        .from(journalEntries)
        .where(eq(journalEntries.referenceDoc, invNumber));

      const linkedIds = linkedEntries.map((e) => e.id);
      if (linkedIds.length > 0) {
        await tx
          .delete(journalEntryLines)
          .where(inArray(journalEntryLines.journalEntryId, linkedIds));
        await tx.delete(journalEntries).where(inArray(journalEntries.id, linkedIds));
      }
      await tx.delete(auditLogs).where(eq(auditLogs.entityId, invNumber));
    }

    await syncBankBalancesInTx(tx, companyCode);
    return { deletedInvoiceNumber: invNumber };
  });
}

export async function deleteBankStatementLineCommand(params: {
  companyCode?: string;
  lineId: number;
}) {
  return await db.transaction(async (tx) => {
    await tx
      .update(journalEntryLines)
      .set({ reconciled: false, bankStatementLineId: null })
      .where(eq(journalEntryLines.bankStatementLineId, params.lineId));

    await tx
      .delete(bankStatementLines)
      .where(eq(bankStatementLines.id, params.lineId));

    return { deletedLineId: params.lineId };
  });
}

export async function resetCompanyDataCommand(params: { companyCode?: string }) {
  const companyCode = normalizeCompanyCode(params.companyCode);
  return await db.transaction(async (tx) => {
    const entries = await tx
      .select({ id: journalEntries.id })
      .from(journalEntries)
      .where(eq(journalEntries.companyCode, companyCode));

    const entryIds = entries.map((e) => e.id);
    if (entryIds.length > 0) {
      await tx
        .delete(journalEntryLines)
        .where(inArray(journalEntryLines.journalEntryId, entryIds));
      await tx
        .delete(journalEntries)
        .where(eq(journalEntries.companyCode, companyCode));
    }

    await tx
      .delete(accountsPayable)
      .where(eq(accountsPayable.companyCode, companyCode));
    await tx
      .delete(accountsReceivable)
      .where(eq(accountsReceivable.companyCode, companyCode));
    await tx
      .delete(bankStatementLines)
      .where(eq(bankStatementLines.companyCode, companyCode));
    await tx
      .delete(auditLogs)
      .where(eq(auditLogs.companyCode, companyCode));
    await tx.delete(idempotencyKeys);

    await tx
      .update(bankAccounts)
      .set({ currentBalance: '0.0000', lastReconciledAt: null })
      .where(eq(bankAccounts.companyCode, companyCode));

    return { resetCompany: companyCode };
  });
}

