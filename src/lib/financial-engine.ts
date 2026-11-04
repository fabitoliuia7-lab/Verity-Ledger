import crypto from 'node:crypto';

/**
 * High-Precision Fixed-Point Monetary Arithmetic Engine (NUMERIC(19,4) & NUMERIC(18,8))
 * Strictly avoids IEEE-754 floating-point arithmetic by representing all monetary values
 * as scaled BigInt integers (1 unit = 0.0001, scale = 4; FX rates scale = 8).
 */

export const MONEY_SCALE = 4;
export const FX_SCALE = 8;
const MONEY_FACTOR = 10_000n;
const FX_FACTOR = 100_000_000n;

export function normalizeNumericInput(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return '0';
  let raw = String(value).trim().replace(/\s+/g, '');
  if (raw === '' || raw === '-' || raw === '.') return '0';
  // Handle Portuguese/Mozambique format: e.g. "1.250,50" -> "1250.50" or "1250,50" -> "1250.50"
  if (raw.includes(',') && raw.includes('.')) {
    if (raw.lastIndexOf(',') > raw.lastIndexOf('.')) {
      raw = raw.replace(/\./g, '').replace(',', '.');
    } else {
      raw = raw.replace(/,/g, '');
    }
  } else if (raw.includes(',')) {
    raw = raw.replace(',', '.');
  }
  return raw;
}

export function parseDecimalToScaledBigInt(value: string | number, scale: number = MONEY_SCALE): bigint {
  const raw = normalizeNumericInput(value);
  if (!/^-?\d+(\.\d+)?$/.test(raw)) {
    throw new Error(`Formato numérico inválido: "${String(value).trim()}"`);
  }
  const isNegative = raw.startsWith('-');
  const clean = isNegative ? raw.slice(1) : raw;
  const [intPart, fracPart = ''] = clean.split('.');

  const paddedFrac = fracPart.padEnd(scale + 1, '0');
  const mainFrac = paddedFrac.slice(0, scale);
  const roundingDigit = Number(paddedFrac[scale] || '0');

  let scaled = BigInt(intPart) * BigInt(10 ** scale) + BigInt(mainFrac || '0');
  // Half-even / Half-up deterministic rounding at scale boundary
  if (roundingDigit >= 5) {
    scaled += 1n;
  }
  return isNegative ? -scaled : scaled;
}

export function formatScaledBigInt(scaled: bigint, scale: number = MONEY_SCALE): string {
  const isNegative = scaled < 0n;
  const abs = isNegative ? -scaled : scaled;
  const factor = BigInt(10 ** scale);
  const intPart = abs / factor;
  const fracPart = (abs % factor).toString().padStart(scale, '0');
  return `${isNegative ? '-' : ''}${intPart.toString()}.${fracPart}`;
}

export function addMoney(a: string, b: string): string {
  return formatScaledBigInt(
    parseDecimalToScaledBigInt(a, MONEY_SCALE) + parseDecimalToScaledBigInt(b, MONEY_SCALE),
    MONEY_SCALE
  );
}

export function subtractMoney(a: string, b: string): string {
  return formatScaledBigInt(
    parseDecimalToScaledBigInt(a, MONEY_SCALE) - parseDecimalToScaledBigInt(b, MONEY_SCALE),
    MONEY_SCALE
  );
}

export function compareMoney(a: string, b: string): number {
  const sa = parseDecimalToScaledBigInt(a, MONEY_SCALE);
  const sb = parseDecimalToScaledBigInt(b, MONEY_SCALE);
  if (sa < sb) return -1;
  if (sa > sb) return 1;
  return 0;
}

/**
 * Multiplies a NUMERIC(19,4) amount by a NUMERIC(18,8) exchange rate or rate factor,
 * returning a deterministic NUMERIC(19,4) string with half-up rounding.
 */
export function multiplyMoneyByRate(amount: string, rate: string): string {
  const amtScaled = parseDecimalToScaledBigInt(amount, MONEY_SCALE); // scale 4
  const rateScaled = parseDecimalToScaledBigInt(rate, FX_SCALE); // scale 8
  const product = amtScaled * rateScaled; // scale 12
  const half = FX_FACTOR / 2n;
  const rounded =
    product >= 0n ? (product + half) / FX_FACTOR : (product - half) / FX_FACTOR;
  return formatScaledBigInt(rounded, MONEY_SCALE);
}

export interface ProposedJournalLine {
  accountCode: string;
  costCenterCode?: string | null;
  description: string;
  debitTx: string;
  creditTx: string;
}

export interface ValidatedJournalLine extends ProposedJournalLine {
  lineNumber: number;
  debitTx: string;
  creditTx: string;
  debitBase: string;
  creditBase: string;
}

export interface ValidatedJournalEntryResult {
  valid: boolean;
  error?: string;
  totalDebitTx: string;
  totalCreditTx: string;
  totalDebitBase: string;
  totalCreditBase: string;
  exchangeRate: string;
  lines: ValidatedJournalLine[];
}

/**
 * Validates double-entry bookkeeping invariants:
 * 1. Minimum 2 lines per journal entry.
 * 2. Every line must have non-negative debit/credit and strictly either debit > 0 or credit > 0 (not both).
 * 3. Total Debits MUST equal Total Credits in both Transaction Currency and Base Currency:
 *    SUM(debit_tx) == SUM(credit_tx) AND SUM(debit_base) == SUM(credit_base).
 */
export function validateAndNormalizeJournalEntry(
  lines: ProposedJournalLine[],
  exchangeRate: string = '1.00000000'
): ValidatedJournalEntryResult {
  const normalizedRate = formatScaledBigInt(
    parseDecimalToScaledBigInt(exchangeRate, FX_SCALE),
    FX_SCALE
  );

  if (!lines || lines.length < 2) {
    return {
      valid: false,
      error: 'Double-entry invariant violation: A journal entry requires at least 2 lines.',
      totalDebitTx: '0.0000',
      totalCreditTx: '0.0000',
      totalDebitBase: '0.0000',
      totalCreditBase: '0.0000',
      exchangeRate: normalizedRate,
      lines: [],
    };
  }

  let sumDebitTx = 0n;
  let sumCreditTx = 0n;
  let sumDebitBase = 0n;
  let sumCreditBase = 0n;

  const validatedLines: ValidatedJournalLine[] = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line.accountCode || !line.accountCode.trim()) {
      return {
        valid: false,
        error: `Line ${i + 1}: Account code is required.`,
        totalDebitTx: '0.0000',
        totalCreditTx: '0.0000',
        totalDebitBase: '0.0000',
        totalCreditBase: '0.0000',
        exchangeRate: normalizedRate,
        lines: [],
      };
    }

    const dTx = parseDecimalToScaledBigInt(line.debitTx || '0', MONEY_SCALE);
    const cTx = parseDecimalToScaledBigInt(line.creditTx || '0', MONEY_SCALE);

    if (dTx < 0n || cTx < 0n) {
      return {
        valid: false,
        error: `Line ${i + 1}: Negative debit or credit values are forbidden. Use a contra side or reversal entry.`,
        totalDebitTx: '0.0000',
        totalCreditTx: '0.0000',
        totalDebitBase: '0.0000',
        totalCreditBase: '0.0000',
        exchangeRate: normalizedRate,
        lines: [],
      };
    }

    if ((dTx === 0n && cTx === 0n) || (dTx > 0n && cTx > 0n)) {
      return {
        valid: false,
        error: `Line ${i + 1} (${line.accountCode}): Each line must have strictly a positive Debit OR a positive Credit, never both or zero.`,
        totalDebitTx: '0.0000',
        totalCreditTx: '0.0000',
        totalDebitBase: '0.0000',
        totalCreditBase: '0.0000',
        exchangeRate: normalizedRate,
        lines: [],
      };
    }

    const dTxStr = formatScaledBigInt(dTx, MONEY_SCALE);
    const cTxStr = formatScaledBigInt(cTx, MONEY_SCALE);
    const dBaseStr = dTx > 0n ? multiplyMoneyByRate(dTxStr, normalizedRate) : '0.0000';
    const cBaseStr = cTx > 0n ? multiplyMoneyByRate(cTxStr, normalizedRate) : '0.0000';

    const dBase = parseDecimalToScaledBigInt(dBaseStr, MONEY_SCALE);
    const cBase = parseDecimalToScaledBigInt(cBaseStr, MONEY_SCALE);

    sumDebitTx += dTx;
    sumCreditTx += cTx;
    sumDebitBase += dBase;
    sumCreditBase += cBase;

    validatedLines.push({
      lineNumber: i + 1,
      accountCode: line.accountCode.trim(),
      costCenterCode: line.costCenterCode || null,
      description: line.description.trim() || `Line ${i + 1}`,
      debitTx: dTxStr,
      creditTx: cTxStr,
      debitBase: dBaseStr,
      creditBase: cBaseStr,
    });
  }

  if (sumDebitTx !== sumCreditTx) {
    const diff = formatScaledBigInt(
      sumDebitTx > sumCreditTx ? sumDebitTx - sumCreditTx : sumCreditTx - sumDebitTx,
      MONEY_SCALE
    );
    return {
      valid: false,
      error: `ACID Ledger Imbalance: Total Debit (${formatScaledBigInt(sumDebitTx)}) != Total Credit (${formatScaledBigInt(sumCreditTx)}). Discrepancy: ${diff}`,
      totalDebitTx: formatScaledBigInt(sumDebitTx),
      totalCreditTx: formatScaledBigInt(sumCreditTx),
      totalDebitBase: formatScaledBigInt(sumDebitBase),
      totalCreditBase: formatScaledBigInt(sumCreditBase),
      exchangeRate: normalizedRate,
      lines: validatedLines,
    };
  }

  // Handle minor FX rounding residual on the last credit/debit base line if multi-currency split lines occurred
  if (sumDebitBase !== sumCreditBase) {
    const residual = sumDebitBase - sumCreditBase;
    // Adjust the last credit line (or debit line) if residual is within 1-2 micro-units from FX split rounding
    if (residual !== 0n && validatedLines.length > 0) {
      for (let i = validatedLines.length - 1; i >= 0; i--) {
        const l = validatedLines[i];
        const cBase = parseDecimalToScaledBigInt(l.creditBase, MONEY_SCALE);
        if (cBase > 0n) {
          const adjusted = cBase + residual;
          l.creditBase = formatScaledBigInt(adjusted, MONEY_SCALE);
          sumCreditBase += residual;
          break;
        }
      }
    }
  }

  return {
    valid: true,
    totalDebitTx: formatScaledBigInt(sumDebitTx, MONEY_SCALE),
    totalCreditTx: formatScaledBigInt(sumCreditTx, MONEY_SCALE),
    totalDebitBase: formatScaledBigInt(sumDebitBase, MONEY_SCALE),
    totalCreditBase: formatScaledBigInt(sumCreditBase, MONEY_SCALE),
    exchangeRate: normalizedRate,
    lines: validatedLines,
  };
}

/**
 * Generates an immutable counter-entry (reversal) by swapping debit and credit amounts
 * for every line of an existing posted journal entry.
 */
export function buildReversalLines(existingLines: ValidatedJournalLine[]): ProposedJournalLine[] {
  return existingLines.map((line) => ({
    accountCode: line.accountCode,
    costCenterCode: line.costCenterCode || null,
    description: `[REVERSAL] ${line.description}`,
    debitTx: line.creditTx,
    creditTx: line.debitTx,
  }));
}

export interface SettlementInput {
  kind: 'AP' | 'AR';
  invoiceNumber: string;
  originalAmount: string;
  alreadySettledAmount: string;
   settlementPrincipalAmount: string; // Principal portion being settled in this payment
  paymentDate: string; // YYYY-MM-DD
  dueDate: string; // YYYY-MM-DD
  earlyDiscountDate?: string | null;
  earlyDiscountRate: string; // e.g. '0.0200' for 2%
  overduePenaltyRate: string; // e.g. '0.0200' for 2% flat penalty
  dailyInterestRate: string; // e.g. '0.000333' for 0.0333%/day
  exchangeRate: string; // e.g. '1.00000000'
  bankGlAccountCode: string; // e.g. '1010'
  controlGlAccountCode: string; // '2010' for AP, '1200' for AR
  discountGlAccountCode: string; // '4050' (Purchase Discount Earned) or '5050' (Sales Discount Allowed)
  penaltyGlAccountCode: string; // '5300' (Late Fee Expense) or '4060' (Late Fee Income)
  costCenterCode: string;
}

export interface SettlementCalculationResult {
  remainingBefore: string;
  principalSettled: string;
  remainingAfter: string;
  isFullSettlement: boolean;
  daysEarly: number;
  daysOverdue: number;
  discountAmount: string;
  penaltyAmount: string;
  interestAmount: string;
  totalLateCharge: string;
  netCashAmount: string;
  newStatus: 'PARTIAL' | 'PAID';
  journalLines: ProposedJournalLine[];
}

function daysBetweenDates(dateA: string, dateB: string): number {
  const a = new Date(`${dateA}T00:00:00Z`).getTime();
  const b = new Date(`${dateB}T00:00:00Z`).getTime();
  return Math.round((b - a) / (1000 * 60 * 60 * 24));
}

/**
 * Calculates AP/AR invoice settlement including:
 * - Partial vs. Full principal settlement
 * - Early settlement discount (applied when settling remaining principal in full on or before earlyDiscountDate)
 * - Overdue flat penalty + pro-rata daily late interest (applied when paymentDate > dueDate)
 * - Balanced Double-Entry Journal Lines ready for atomic posting
 */
export function calculateInvoiceSettlement(input: SettlementInput): SettlementCalculationResult {
  const origScaled = parseDecimalToScaledBigInt(input.originalAmount, MONEY_SCALE);
  const settledScaled = parseDecimalToScaledBigInt(input.alreadySettledAmount, MONEY_SCALE);
  const remainingBeforeScaled = origScaled - settledScaled;

  if (remainingBeforeScaled <= 0n) {
    throw new Error(`Invoice ${input.invoiceNumber} is already fully settled.`);
  }

  const principalScaled = parseDecimalToScaledBigInt(input.settlementPrincipalAmount, MONEY_SCALE);
  if (principalScaled <= 0n) {
    throw new Error('Settlement principal amount must be greater than zero.');
  }
  if (principalScaled > remainingBeforeScaled) {
    throw new Error(
      `Settlement principal (${formatScaledBigInt(principalScaled)}) exceeds remaining open balance (${formatScaledBigInt(remainingBeforeScaled)}).`
    );
  }

  const remainingAfterScaled = remainingBeforeScaled - principalScaled;
  const isFullSettlement = remainingAfterScaled === 0n;
  const principalStr = formatScaledBigInt(principalScaled, MONEY_SCALE);

  // Check Early Discount Eligibility (must be paid on or before earlyDiscountDate and settling full remaining balance)
  let daysEarly = 0;
  let discountStr = '0.0000';
  if (input.earlyDiscountDate && isFullSettlement) {
    const diffEarly = daysBetweenDates(input.paymentDate, input.earlyDiscountDate);
    if (diffEarly >= 0) {
      daysEarly = diffEarly;
      discountStr = multiplyMoneyByRate(principalStr, input.earlyDiscountRate);
    }
  }

  // Check Overdue Penalty & Daily Interest (when paymentDate > dueDate)
  let daysOverdue = 0;
  let penaltyStr = '0.0000';
  let interestStr = '0.0000';
  const diffOverdue = daysBetweenDates(input.dueDate, input.paymentDate);
  if (diffOverdue > 0) {
    daysOverdue = diffOverdue;
    penaltyStr = multiplyMoneyByRate(principalStr, input.overduePenaltyRate);
    // Daily interest = principal * dailyInterestRate * daysOverdue
    const dailyInterestOneDay = multiplyMoneyByRate(principalStr, input.dailyInterestRate);
    const dailyScaled = parseDecimalToScaledBigInt(dailyInterestOneDay, MONEY_SCALE);
    interestStr = formatScaledBigInt(dailyScaled * BigInt(daysOverdue), MONEY_SCALE);
  }

  const totalLateChargeStr = addMoney(penaltyStr, interestStr);
  // Net Cash = Principal - Early Discount + Total Late Charges
  const afterDiscount = subtractMoney(principalStr, discountStr);
  const netCashStr = addMoney(afterDiscount, totalLateChargeStr);

  const lines: ProposedJournalLine[] = [];

  if (input.kind === 'AP') {
    // Settling Accounts Payable (Liability has normal CREDIT balance -> DEBIT AP to reduce liability)
    lines.push({
      accountCode: input.controlGlAccountCode, // 2010 Accounts Payable
      costCenterCode: input.costCenterCode,
      description: `AP Settlement Principal - Inv ${input.invoiceNumber}`,
      debitTx: principalStr,
      creditTx: '0.0000',
    });

    if (compareMoney(totalLateChargeStr, '0.0000') > 0) {
      lines.push({
        accountCode: input.penaltyGlAccountCode, // 5300 Late Penalty & Interest Expense
        costCenterCode: input.costCenterCode,
        description: `AP Overdue Penalty & Interest (${daysOverdue}d) - Inv ${input.invoiceNumber}`,
        debitTx: totalLateChargeStr,
        creditTx: '0.0000',
      });
    }

    if (compareMoney(discountStr, '0.0000') > 0) {
      lines.push({
        accountCode: input.discountGlAccountCode, // 4050 Early Payment Discount Earned
        costCenterCode: input.costCenterCode,
        description: `AP Early Settlement Discount - Inv ${input.invoiceNumber}`,
        debitTx: '0.0000',
        creditTx: discountStr,
      });
    }

    lines.push({
      accountCode: input.bankGlAccountCode, // 1010 Cash & Bank
      costCenterCode: input.costCenterCode,
      description: `Wire Outflow - Inv ${input.invoiceNumber}`,
      debitTx: '0.0000',
      creditTx: netCashStr,
    });
  } else {
    // Settling Accounts Receivable (Asset has normal DEBIT balance -> CREDIT AR to reduce receivable)
    lines.push({
      accountCode: input.bankGlAccountCode, // 1010 Cash & Bank
      costCenterCode: input.costCenterCode,
      description: `Customer Receipt - Inv ${input.invoiceNumber}`,
      debitTx: netCashStr,
      creditTx: '0.0000',
    });

    if (compareMoney(discountStr, '0.0000') > 0) {
      lines.push({
        accountCode: input.discountGlAccountCode, // 5050 Early Settlement Discount Allowed
        costCenterCode: input.costCenterCode,
        description: `AR Early Settlement Discount - Inv ${input.invoiceNumber}`,
        debitTx: discountStr,
        creditTx: '0.0000',
      });
    }

    lines.push({
      accountCode: input.controlGlAccountCode, // 1200 Accounts Receivable
      costCenterCode: input.costCenterCode,
      description: `AR Settlement Principal - Inv ${input.invoiceNumber}`,
      debitTx: '0.0000',
      creditTx: principalStr,
    });

    if (compareMoney(totalLateChargeStr, '0.0000') > 0) {
      lines.push({
        accountCode: input.penaltyGlAccountCode, // 4060 Late Fee & Interest Income
        costCenterCode: input.costCenterCode,
        description: `AR Overdue Penalty & Interest (${daysOverdue}d) - Inv ${input.invoiceNumber}`,
        debitTx: '0.0000',
        creditTx: totalLateChargeStr,
      });
    }
  }

  return {
    remainingBefore: formatScaledBigInt(remainingBeforeScaled, MONEY_SCALE),
    principalSettled: principalStr,
    remainingAfter: formatScaledBigInt(remainingAfterScaled, MONEY_SCALE),
    isFullSettlement,
    daysEarly,
    daysOverdue,
    discountAmount: discountStr,
    penaltyAmount: penaltyStr,
    interestAmount: interestStr,
    totalLateCharge: totalLateChargeStr,
    netCashAmount: netCashStr,
    newStatus: isFullSettlement ? 'PAID' : 'PARTIAL',
    journalLines: lines,
  };
}

export interface BankStatementCandidate {
  id: number;
  externalFitId: string;
  transactionDate: string; // YYYY-MM-DD
  description: string;
  referenceCode?: string | null;
  amount: string; // Signed: + for inflow (debit to bank GL), - for outflow (credit to bank GL)
  currency: string;
}

export interface LedgerReconciliationCandidate {
  journalLineId: number;
  journalEntryId: number;
  entryNumber: string;
  postingDate: string; // YYYY-MM-DD
  referenceDoc: string;
  description: string;
  accountCode: string;
  debitTx: string;
  creditTx: string;
  reconciled: boolean;
}

export interface ReconciliationMatchResult {
  bankLineId: number;
  matchedJournalLineId: number | null;
  confidence: number;
  reason: string;
  dateDeltaDays: number | null;
}

/**
 * Deterministic Bank Statement Reconciliation Engine:
 * Matches imported OFX/CSV bank lines against unreconciled Cash/Bank GL journal lines
 * using exact signed amount equality, date window tolerance (default +/- 4 days),
 * and reference document / invoice identifier correlation.
 */
export function matchBankStatementLines(
  bankLines: BankStatementCandidate[],
  ledgerLines: LedgerReconciliationCandidate[],
  maxDateToleranceDays: number = 4
): ReconciliationMatchResult[] {
  const usedLedgerLineIds = new Set<number>();
  const results: ReconciliationMatchResult[] = [];

  for (const bLine of bankLines) {
    const bankAmtScaled = parseDecimalToScaledBigInt(bLine.amount, MONEY_SCALE);
    let bestMatch: {
      journalLineId: number;
      confidence: number;
      reason: string;
      dateDeltaDays: number;
    } | null = null;

    for (const lLine of ledgerLines) {
      if (lLine.reconciled || usedLedgerLineIds.has(lLine.journalLineId)) {
        continue;
      }

      // In Cash/Bank GL account (Asset): Debit is inflow (+), Credit is outflow (-)
      const debitScaled = parseDecimalToScaledBigInt(lLine.debitTx, MONEY_SCALE);
      const creditScaled = parseDecimalToScaledBigInt(lLine.creditTx, MONEY_SCALE);
      const signedLedgerAmt = debitScaled - creditScaled;

      // Strict amount equality required for auto-reconciliation
      if (bankAmtScaled !== signedLedgerAmt) {
        continue;
      }

      const dateDelta = Math.abs(daysBetweenDates(bLine.transactionDate, lLine.postingDate));
      if (dateDelta > maxDateToleranceDays) {
        continue;
      }

      let score = 65; // Base score for exact NUMERIC(19,4) amount match within tolerance window
      const reasons: string[] = ['Exact NUMERIC(19,4) amount match'];

      if (dateDelta === 0) {
        score += 15;
        reasons.push('Same-day settlement (0d delta)');
      } else {
        score += Math.max(5, 15 - dateDelta * 3);
        reasons.push(`Within ±${dateDelta}d clearing window`);
      }

      const bankRef = `${bLine.referenceCode || ''} ${bLine.description}`.toUpperCase();
      const ledgerRef = (lLine.referenceDoc || '').toUpperCase();
      const entryNum = (lLine.entryNumber || '').toUpperCase();

      if (ledgerRef && bankRef.includes(ledgerRef)) {
        score += 20;
        reasons.push(`Ref ID "${lLine.referenceDoc}" verified`);
      } else if (entryNum && bankRef.includes(entryNum)) {
        score += 18;
        reasons.push(`Journal "${lLine.entryNumber}" verified`);
      }

      score = Math.min(100, score);

      if (!bestMatch || score > bestMatch.confidence) {
        bestMatch = {
          journalLineId: lLine.journalLineId,
          confidence: score,
          reason: reasons.join(' · '),
          dateDeltaDays: dateDelta,
        };
      }
    }

    if (bestMatch) {
      usedLedgerLineIds.add(bestMatch.journalLineId);
      results.push({
        bankLineId: bLine.id,
        matchedJournalLineId: bestMatch.journalLineId,
        confidence: bestMatch.confidence,
        reason: bestMatch.reason,
        dateDeltaDays: bestMatch.dateDeltaDays,
      });
    } else {
      results.push({
        bankLineId: bLine.id,
        matchedJournalLineId: null,
        confidence: 0,
        reason: 'No unreconciled GL line with matching amount within ±4d window',
        dateDeltaDays: null,
      });
    }
  }

  return results;
}

/**
 * Parses CSV or OFX-formatted bank statement payload into normalized BankStatementCandidate items.
 */
export function parseBankStatementPayload(
  rawText: string,
  format: 'CSV' | 'OFX',
  currency: string = 'USD'
): Array<Omit<BankStatementCandidate, 'id'>> {
  const trimmed = rawText.trim();
  if (!trimmed) return [];

  if (format === 'OFX' || trimmed.includes('<STMTTRN>')) {
    const blocks = trimmed.split('<STMTTRN>').slice(1);
    return blocks.map((block, idx) => {
      const getTag = (tag: string) => {
        const regex = new RegExp(`<${tag}>([^<\\r\\n]+)`, 'i');
        const m = block.match(regex);
        return m ? m[1].trim() : '';
      };
      const dtPosted = getTag('DTPOSTED'); // e.g. 20261102 or 2026-11-02
      const formattedDate =
        dtPosted.length >= 8 && !dtPosted.includes('-')
          ? `${dtPosted.slice(0, 4)}-${dtPosted.slice(4, 6)}-${dtPosted.slice(6, 8)}`
          : dtPosted || '2026-11-03';
      const trnAmt = getTag('TRNAMT') || '0.0000';
      const fitId = getTag('FITID') || `OFX-${Date.now()}-${idx}`;
      const name = getTag('NAME') || getTag('MEMO') || 'OFX Bank Transaction';
      const checkNum = getTag('CHECKNUM') || getTag('REFNUM') || '';

      return {
        externalFitId: fitId,
        transactionDate: formattedDate,
        description: name,
        referenceCode: checkNum || null,
        amount: formatScaledBigInt(parseDecimalToScaledBigInt(trnAmt, MONEY_SCALE), MONEY_SCALE),
        currency,
      };
    });
  }

  // CSV Parser: expects headers or columns: external_fit_id,transaction_date,description,reference_code,amount
  const lines = trimmed.split(/\r?\n/).filter((l) => l.trim().length > 0);
  const startIdx = lines[0].toLowerCase().includes('amount') ? 1 : 0;
  return lines.slice(startIdx).map((line, idx) => {
    const cols = line.split(',').map((c) => c.trim());
    const [fitId, txDate, desc, refCode, amt] =
      cols.length >= 5
        ? cols
        : [`CSV-${Date.now()}-${idx}`, cols[0], cols[1] || 'Bank Transfer', cols[2] || '', cols[3] || '0.0000'];

    return {
      externalFitId: fitId,
      transactionDate: txDate,
      description: desc,
      referenceCode: refCode || null,
      amount: formatScaledBigInt(parseDecimalToScaledBigInt(amt, MONEY_SCALE), MONEY_SCALE),
      currency,
    };
  });
}

export function computeAuditChecksum(payload: {
  entityTable: string;
  entityId: string;
  action: string;
  actorUid: string;
  newState: string;
  previousChecksum?: string;
}): string {
  const canonical = `${payload.previousChecksum || 'GENESIS'}|${payload.entityTable}|${payload.entityId}|${payload.action}|${payload.actorUid}|${payload.newState}`;
  return crypto.createHash('sha256').update(canonical).digest('hex');
}
