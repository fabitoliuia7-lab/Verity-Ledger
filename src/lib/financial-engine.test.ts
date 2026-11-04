import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addMoney,
  subtractMoney,
  multiplyMoneyByRate,
  validateAndNormalizeJournalEntry,
  buildReversalLines,
  calculateInvoiceSettlement,
  matchBankStatementLines,
  parseBankStatementPayload,
} from './financial-engine';

test('NUMERIC(19,4) arithmetic avoids IEEE-754 floating-point drift (0.1 + 0.2 == 0.3000)', () => {
  assert.equal(addMoney('0.1000', '0.2000'), '0.3000');
  assert.equal(addMoney('1250000.5525', '849999.4475'), '2100000.0000');
  assert.equal(subtractMoney('1000.0000', '0.0001'), '999.9999');
});

test('Multi-currency exchange rate conversion NUMERIC(18,8) rounds deterministically to NUMERIC(19,4)', () => {
  // 10,000.0000 EUR at 1.08452500 USD/EUR = 10,845.2500 USD
  assert.equal(multiplyMoneyByRate('10000.0000', '1.08452500'), '10845.2500');
});

test('Double-entry validation enforces SUM(debit) == SUM(credit) and rejects unbalanced entries', () => {
  const unbalanced = validateAndNormalizeJournalEntry([
    { accountCode: '1010', description: 'Cash receipt', debitTx: '5000.0000', creditTx: '0.0000' },
    { accountCode: '4010', description: 'SaaS Revenue', debitTx: '0.0000', creditTx: '4999.9900' },
  ]);
  assert.equal(unbalanced.valid, false);
  assert.match(unbalanced.error || '', /ACID Ledger Imbalance/);

  const balanced = validateAndNormalizeJournalEntry(
    [
      { accountCode: '1010', description: 'EUR Wire Receipt', debitTx: '10000.0000', creditTx: '0.0000' },
      { accountCode: '4010', description: 'Enterprise License', debitTx: '0.0000', creditTx: '10000.0000' },
    ],
    '1.08500000'
  );
  assert.equal(balanced.valid, true);
  assert.equal(balanced.totalDebitTx, '10000.0000');
  assert.equal(balanced.totalCreditTx, '10000.0000');
  assert.equal(balanced.totalDebitBase, '10850.0000');
  assert.equal(balanced.totalCreditBase, '10850.0000');
});

test('Counter-entry reversal swaps debits and credits and remains balanced', () => {
  const original = validateAndNormalizeJournalEntry([
    { accountCode: '5100', description: 'Cloud Infrastructure', debitTx: '2400.0000', creditTx: '0.0000' },
    { accountCode: '2010', description: 'Vendor Payable', debitTx: '0.0000', creditTx: '2400.0000' },
  ]);
  const reversalProposed = buildReversalLines(original.lines);
  const reversalValidated = validateAndNormalizeJournalEntry(reversalProposed);

  assert.equal(reversalValidated.valid, true);
  assert.equal(reversalValidated.lines[0].debitTx, '0.0000');
  assert.equal(reversalValidated.lines[0].creditTx, '2400.0000');
  assert.equal(reversalValidated.lines[1].debitTx, '2400.0000');
  assert.equal(reversalValidated.lines[1].creditTx, '0.0000');
});

test('AP early settlement discount and overdue penalty generate balanced journal lines', () => {
  // 1. Early settlement with 2% discount
  const earlyResult = calculateInvoiceSettlement({
    kind: 'AP',
    invoiceNumber: 'AP-2026-104',
    originalAmount: '10000.0000',
    alreadySettledAmount: '0.0000',
    settlementPrincipalAmount: '10000.0000',
    paymentDate: '2026-11-05',
    dueDate: '2026-11-30',
    earlyDiscountDate: '2026-11-10',
    earlyDiscountRate: '0.0200',
    overduePenaltyRate: '0.0200',
    dailyInterestRate: '0.000333',
    exchangeRate: '1.00000000',
    bankGlAccountCode: '1010',
    controlGlAccountCode: '2010',
    discountGlAccountCode: '4050',
    penaltyGlAccountCode: '5300',
    costCenterCode: 'CC-100',
  });

  assert.equal(earlyResult.discountAmount, '200.0000');
  assert.equal(earlyResult.netCashAmount, '9800.0000');
  assert.equal(earlyResult.newStatus, 'PAID');
  const validatedEarlyJE = validateAndNormalizeJournalEntry(earlyResult.journalLines);
  assert.equal(validatedEarlyJE.valid, true);
  assert.equal(validatedEarlyJE.totalDebitTx, '10000.0000');

  // 2. Overdue settlement (10 days late: 2% penalty + 10 * 0.05%/day interest = 2.5%)
  const overdueResult = calculateInvoiceSettlement({
    kind: 'AR',
    invoiceNumber: 'AR-2026-209',
    originalAmount: '20000.0000',
    alreadySettledAmount: '0.0000',
    settlementPrincipalAmount: '20000.0000',
    paymentDate: '2026-11-15',
    dueDate: '2026-11-05',
    earlyDiscountDate: '2026-10-25',
    earlyDiscountRate: '0.0150',
    overduePenaltyRate: '0.0200',
    dailyInterestRate: '0.000500',
    exchangeRate: '1.00000000',
    bankGlAccountCode: '1010',
    controlGlAccountCode: '1200',
    discountGlAccountCode: '5050',
    penaltyGlAccountCode: '4060',
    costCenterCode: 'CC-200',
  });

  assert.equal(overdueResult.daysOverdue, 10);
  assert.equal(overdueResult.penaltyAmount, '400.0000');
  assert.equal(overdueResult.interestAmount, '100.0000');
  assert.equal(overdueResult.netCashAmount, '20500.0000');
  const validatedOverdueJE = validateAndNormalizeJournalEntry(overdueResult.journalLines);
  assert.equal(validatedOverdueJE.valid, true);
  assert.equal(validatedOverdueJE.totalDebitTx, '20500.0000');
});

test('Bank statement reconciliation matches OFX/CSV lines within date tolerance and reference ID', () => {
  const parsedOfx = parseBankStatementPayload(
    `<STMTTRN><TRNTYPE>CREDIT<DTPOSTED>20261102<TRNAMT>45000.0000<FITID>FIT-9001<NAME>ACME CORP<REFNUM>AR-2026-001</STMTTRN>`,
    'OFX'
  );
  assert.equal(parsedOfx.length, 1);
  assert.equal(parsedOfx[0].transactionDate, '2026-11-02');
  assert.equal(parsedOfx[0].amount, '45000.0000');

  const matches = matchBankStatementLines(
    [{ id: 1, ...parsedOfx[0] }],
    [
      {
        journalLineId: 55,
        journalEntryId: 12,
        entryNumber: 'JE-2026-0012',
        postingDate: '2026-11-01',
        referenceDoc: 'AR-2026-001',
        description: 'Customer Wire Receipt',
        accountCode: '1010',
        debitTx: '45000.0000',
        creditTx: '0.0000',
        reconciled: false,
      },
    ]
  );

  assert.equal(matches[0].matchedJournalLineId, 55);
  assert.ok(matches[0].confidence >= 90);
});

test('Statutory DRE and Balancete PDF and CSV exports include Company Name and NUIT in header (Mozambique PGC-NIRF)', async () => {
  const { COMPANIES } = await import('../types/erp.ts');
  const {
    buildTrialBalanceCsv,
    buildDreCsv,
    buildTrialBalancePdfBytes,
    buildDrePdfBytes,
  } = await import('./report-exporter.ts');

  const primeway = COMPANIES.PRIMEWAY;
  const edunova = COMPANIES.EDUNOVA;

  const sampleAccounts = [
    {
      id: 1,
      code: '1010',
      name: 'Millennium bim — Conta Operacional (MZN)',
      accountType: 'ASSET' as const,
      normalBalance: 'DEBIT' as const,
      cashFlowCategory: 'CASH',
      currency: 'MZN',
      isReconcilable: true,
      debitTotal: '150000.0000',
      creditTotal: '0.0000',
      netBalance: '150000.0000',
    },
    {
      id: 2,
      code: '4010',
      name: 'Prestação de Serviços Logísticos',
      accountType: 'REVENUE' as const,
      normalBalance: 'CREDIT' as const,
      cashFlowCategory: 'OPERATING',
      currency: 'MZN',
      isReconcilable: false,
      debitTotal: '0.0000',
      creditTotal: '150000.0000',
      netBalance: '150000.0000',
    },
  ];

  const sampleReports = {
    accrualIncomeStatement: {
      basis: 'ACCRUAL' as const,
      revenueItems: [{ code: '4010', name: 'Prestação de Serviços Logísticos', amount: '150000.0000' }],
      expenseItems: [{ code: '5100', name: 'Fornecimentos e Serviços', amount: '30000.0000' }],
      totalRevenue: '150000.0000',
      totalExpense: '30000.0000',
      netIncome: '120000.0000',
    },
    cashIncomeStatement: {
      basis: 'CASH' as const,
      revenueItems: [{ code: '4010', name: 'Prestação de Serviços Logísticos', amount: '150000.0000' }],
      expenseItems: [],
      totalRevenue: '150000.0000',
      totalExpense: '0.0000',
      netIncome: '150000.0000',
    },
    cashFlowStatement: {
      operatingInflows: '150000.0000',
      operatingOutflows: '30000.0000',
      netOperatingCashFlow: '120000.0000',
      investingCashFlow: '0.0000',
      financingCashFlow: '0.0000',
      totalEndingCash: '120000.0000',
    },
    cashFlowForecast: {
      currentCashBase: '120000.0000',
      projectedArInflows: '0.0000',
      projectedApOutflows: '0.0000',
      projectedNetCashPosition: '120000.0000',
    },
  };

  const tbCsv = buildTrialBalanceCsv(primeway, sampleAccounts, '2026-11-03');
  assert.ok(tbCsv.includes(primeway.name));
  assert.ok(tbCsv.includes(primeway.nuit));
  assert.ok(tbCsv.includes('BALANCETE GERAL'));

  const dreCsv = buildDreCsv(edunova, sampleReports, 'ACCRUAL', '2026-11-03');
  assert.ok(dreCsv.includes(edunova.name));
  assert.ok(dreCsv.includes(edunova.nuit));
  assert.ok(dreCsv.includes('DEMONSTRACAO DE RESULTADOS'));

  const tbPdf = buildTrialBalancePdfBytes(primeway, sampleAccounts, '2026-11-03');
  const tbPdfText = Buffer.from(tbPdf).toString('latin1');
  assert.ok(tbPdfText.startsWith('%PDF-1.4'));
  assert.ok(tbPdfText.includes(primeway.nuit));

  const drePdf = buildDrePdfBytes(edunova, sampleReports, 'ACCRUAL', '2026-11-03');
  const drePdfText = Buffer.from(drePdf).toString('latin1');
  assert.ok(drePdfText.startsWith('%PDF-1.4'));
  assert.ok(drePdfText.includes(edunova.nuit));
});

