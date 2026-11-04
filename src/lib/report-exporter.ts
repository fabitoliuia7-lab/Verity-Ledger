import {
  AccountItem,
  CompanyProfile,
  FinancialReportsData,
  IncomeStatementData,
  PayableInvoiceItem,
  ReceivableInvoiceItem,
  formatCurrencyDisplay,
} from '../types/erp.ts';
import { addMoney, subtractMoney } from './financial-engine.ts';

export interface ExportMetadata {
  company: CompanyProfile;
  emissionDate?: string;
  fiscalYear?: string;
}

function escapeCsvCell(value: string | number): string {
  const str = String(value ?? '');
  if (str.includes(';') || str.includes(',') || str.includes('"') || str.includes('\n')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * Generates an official Mozambican PGC-NIRF CSV for the Trial Balance (Balancete Geral)
 * including the statutory header with Company Name and NUIT.
 */
export function buildTrialBalanceCsv(
  company: CompanyProfile,
  accounts: AccountItem[],
  emissionDate: string = '2026-11-03'
): string {
  let totalDebits = '0.0000';
  let totalCredits = '0.0000';
  for (const acc of accounts) {
    totalDebits = addMoney(totalDebits, acc.debitTotal);
    totalCredits = addMoney(totalCredits, acc.creditTotal);
  }
  const isBalanced = totalDebits === totalCredits;

  const rows: string[][] = [
    ['REPUBLICA DE MOCAMBIQUE - DEMONSTRACOES FINANCEIRAS OFICIAIS (PGC-NIRF)'],
    ['RELATORIO', 'BALANCETE GERAL DE VERIFICACAO DO RAZAO (PGC-NIRF - Decreto n.o 70/2009)'],
    ['ENTIDADE / EMPRESA', company.name],
    ['DESIGNACAO COMERCIAL', company.shortName],
    ['NUIT (NUMERO UNICO DE IDENTIFICACAO TRIBUTARIA)', company.nuit],
    ['DOMICILIO FISCAL / SEDE', company.location],
    ['SECTOR DE ACTIVIDADE', company.sector],
    ['MOEDA OFICIAL DE RELATO', 'Metical Mocambicano (MZN)'],
    ['DATA DE EMISSAO', emissionDate],
    ['ESTADO DO BALANCETE', isBalanced ? 'BALANCEADO (Debito = Credito)' : 'DESBALANCEADO'],
    [],
    [
      'Codigo PGC',
      'Designacao da Conta (PGC-NIRF)',
      'Classe / Tipo',
      'Natureza do Saldo',
      'Categoria Fluxo de Caixa',
      'Total Debito (MZN)',
      'Total Credito (MZN)',
      'Saldo Liquido (MZN)',
    ],
  ];

  for (const acc of accounts) {
    rows.push([
      acc.code,
      acc.name,
      acc.accountType,
      acc.normalBalance,
      acc.cashFlowCategory,
      Number(acc.debitTotal).toFixed(2),
      Number(acc.creditTotal).toFixed(2),
      Number(acc.netBalance).toFixed(2),
    ]);
  }

  rows.push([]);
  rows.push([
    'TOTAIS DE CONTROLO',
    `Total de Contas: ${accounts.length}`,
    '',
    '',
    '',
    Number(totalDebits).toFixed(2),
    Number(totalCredits).toFixed(2),
    '0.00',
  ]);

  const csvBody = rows.map((r) => r.map(escapeCsvCell).join(';')).join('\r\n');
  // Prepend UTF-8 BOM for Microsoft Excel compatibility in Mozambique
  return `\uFEFF${csvBody}\r\n`;
}

/**
 * Generates an official Mozambican PGC-NIRF CSV for the Income Statement (DRE)
 * including the statutory header with Company Name and NUIT.
 */
export function buildDreCsv(
  company: CompanyProfile,
  reports: FinancialReportsData,
  basis: 'ACCRUAL' | 'CASH' = 'ACCRUAL',
  emissionDate: string = '2026-11-03'
): string {
  const activeDre: IncomeStatementData =
    basis === 'ACCRUAL' ? reports.accrualIncomeStatement : reports.cashIncomeStatement;
  const basisLabel =
    basis === 'ACCRUAL'
      ? 'Regime de Acrescimo / Competencia (PGC-NIRF)'
      : 'Regime de Caixa (Tesouraria Realizada)';

  const rows: string[][] = [
    ['REPUBLICA DE MOCAMBIQUE - DEMONSTRACOES FINANCEIRAS OFICIAIS (PGC-NIRF)'],
    ['RELATORIO', 'DEMONSTRACAO DE RESULTADOS POR NATUREZAS (DRE - Decreto n.o 70/2009)'],
    ['ENTIDADE / EMPRESA', company.name],
    ['DESIGNACAO COMERCIAL', company.shortName],
    ['NUIT (NUMERO UNICO DE IDENTIFICACAO TRIBUTARIA)', company.nuit],
    ['DOMICILIO FISCAL / SEDE', company.location],
    ['SECTOR DE ACTIVIDADE', company.sector],
    ['REGIME CONTABILISTICO', basisLabel],
    ['MOEDA OFICIAL DE RELATO', 'Metical Mocambicano (MZN)'],
    ['DATA DE EMISSAO', emissionDate],
    [],
    ['Codigo PGC', 'Rubrica / Natureza Contabilistica', 'Secao DRE', 'Montante (MZN)'],
    ['---', '1. RENDIMENTOS E GANHOS OPERACIONAIS', 'RENDIMENTOS', ''],
  ];

  for (const rev of activeDre.revenueItems) {
    rows.push([
      rev.code,
      rev.name,
      'RENDIMENTO OPERACIONAL',
      Number(rev.amount).toFixed(2),
    ]);
  }

  rows.push([
    'SUBTOTAL-4',
    'TOTAL DE RENDIMENTOS E GANHOS OPERACIONAIS (A)',
    'SUBTOTAL',
    Number(activeDre.totalRevenue).toFixed(2),
  ]);
  rows.push([]);
  rows.push(['---', '2. GASTOS E PERDAS OPERACIONAIS E FINANCEIROS', 'GASTOS', '']);

  for (const exp of activeDre.expenseItems) {
    rows.push([
      exp.code,
      exp.name,
      'GASTO OPERACIONAL',
      `-${Number(exp.amount).toFixed(2)}`,
    ]);
  }

  rows.push([
    'SUBTOTAL-5',
    'TOTAL DE GASTOS E PERDAS OPERACIONAIS (B)',
    'SUBTOTAL',
    `-${Number(activeDre.totalExpense).toFixed(2)}`,
  ]);
  rows.push([]);
  rows.push([
    'RESULTADO',
    `RESULTADO LIQUIDO DO PERIODO (A - B) — ${company.shortName}`,
    'RESULTADO LIQUIDO',
    Number(activeDre.netIncome).toFixed(2),
  ]);
  rows.push([]);
  rows.push(['---', '3. RESUMO DE FLUXOS DE CAIXA E LIQUIDEZ (MZN)', 'TESOURARIA', '']);
  rows.push([
    'CF-IN',
    'Recebimentos Operacionais de Clientes (Inflows)',
    'FLUXO DE CAIXA',
    Number(reports.cashFlowStatement.operatingInflows).toFixed(2),
  ]);
  rows.push([
    'CF-OUT',
    'Pagamentos Operacionais a Fornecedores e Pessoal (Outflows)',
    'FLUXO DE CAIXA',
    `-${Number(reports.cashFlowStatement.operatingOutflows).toFixed(2)}`,
  ]);
  rows.push([
    'CF-NET',
    'Caixa e Equivalentes de Caixa no Fim do Periodo',
    'DISPONIBILIDADES',
    Number(reports.cashFlowStatement.totalEndingCash).toFixed(2),
  ]);

  const csvBody = rows.map((r) => r.map(escapeCsvCell).join(';')).join('\r\n');
  return `\uFEFF${csvBody}\r\n`;
}

/**
 * Converts a UTF-8 string into a safe PDF WinAnsi (Latin-1) literal string.
 * Maps typographic punctuation (e.g. em-dash, bullets) to WinAnsi equivalents
 * and escapes parentheses/backslashes.
 */
function toPdfLiteral(input: string): string {
  const normalized = (input || '')
    .replace(/—/g, ' - ')
    .replace(/–/g, '-')
    .replace(/·/g, '|')
    .replace(/•/g, '*')
    .replace(/“|”/g, '"')
    .replace(/‘|’/g, "'");

  let out = '';
  for (let i = 0; i < normalized.length; i++) {
    const code = normalized.charCodeAt(i);
    if (code === 40 || code === 41 || code === 92) {
      // Escape '(', ')', '\'
      out += '\\' + normalized[i];
    } else if (code >= 32 && code <= 126) {
      out += normalized[i];
    } else if (code >= 160 && code <= 255) {
      // Octal escape for WinAnsi / ISO-8859-1 accented Portuguese characters (ç, ã, õ, é, í, ó, º, etc.)
      out += '\\' + code.toString(8).padStart(3, '0');
    } else {
      out += ' ';
    }
  }
  return `(${out})`;
}

export interface PdfReportLine {
  kind: 'SECTION' | 'TABLE_HEADER' | 'ROW' | 'TOTAL' | 'SPACER' | 'SIGNATURE';
  col1?: string;
  col2?: string;
  col3?: string;
  col4?: string;
  col5?: string;
}

/**
 * Builds a valid single-page or multi-page A4 PDF document (PDF 1.4) with official
 * Mozambican statutory header (Company Name, NUIT, Location, PGC-NIRF metadata).
 */
export function buildStatutoryPdfBytes(params: {
  company: CompanyProfile;
  reportTitle: string;
  reportSubtitle: string;
  emissionDate: string;
  lines: PdfReportLine[];
  columnsMode: 'DRE' | 'BALANCETE';
}): Uint8Array {
  const { company, reportTitle, reportSubtitle, emissionDate, lines, columnsMode } = params;

  const streamOps: string[] = [];

  // 1. Top Dark Slate Statutory Banner Box
  streamOps.push('0.06 0.09 0.16 rg');
  streamOps.push('36 742 523 68 re f');

  // Header Text inside Dark Banner
  streamOps.push('1 1 1 rg');
  streamOps.push('BT /F2 8 Tf 48 794 Td ' + toPdfLiteral('REPUBLICA DE MOCAMBIQUE  |  CONFORMIDADE FISCAL PGC-NIRF (DECRETO N.º 70/2009)') + ' Tj ET');
  streamOps.push('BT /F2 14 Tf 48 775 Td ' + toPdfLiteral(company.name.toUpperCase()) + ' Tj ET');
  streamOps.push(
    'BT /F2 9 Tf 48 756 Td ' +
      toPdfLiteral(
        `NUIT: ${company.nuit}   |   Sede: ${company.location}   |   Sector: ${company.sector}   |   Moeda: MZN`
      ) +
      ' Tj ET'
  );

  // 2. Report Title & Metadata Box
  streamOps.push('0.96 0.97 0.98 rg');
  streamOps.push('36 694 523 42 re f');
  streamOps.push('0.82 0.85 0.90 RG 0.7 w 36 694 523 42 re S');

  streamOps.push('0.06 0.09 0.16 rg');
  streamOps.push('BT /F2 11 Tf 48 719 Td ' + toPdfLiteral(reportTitle) + ' Tj ET');
  streamOps.push('0.28 0.33 0.41 rg');
  streamOps.push(
    'BT /F1 8.5 Tf 48 704 Td ' +
      toPdfLiteral(`${reportSubtitle}   |   Data de Emissão: ${emissionDate}`) +
      ' Tj ET'
  );

  let y = 674;

  for (const line of lines) {
    if (y < 75) break; // Keep within A4 page margins

    if (line.kind === 'SPACER') {
      y -= 8;
      continue;
    }

    if (line.kind === 'SECTION') {
      streamOps.push('0.93 0.95 0.97 rg');
      streamOps.push(`36 ${y - 4} 523 16 re f`);
      streamOps.push('0.06 0.09 0.16 rg');
      streamOps.push(`BT /F2 8.5 Tf 42 ${y} Td ` + toPdfLiteral(line.col1 || '') + ' Tj ET');
      y -= 18;
      continue;
    }

    if (line.kind === 'TABLE_HEADER') {
      streamOps.push('0.12 0.16 0.23 rg');
      streamOps.push(`36 ${y - 4} 523 16 re f`);
      streamOps.push('1 1 1 rg');
      if (columnsMode === 'BALANCETE') {
        streamOps.push(`BT /F2 7.5 Tf 42 ${y} Td ` + toPdfLiteral(line.col1 || 'Código') + ' Tj ET');
        streamOps.push(`BT /F2 7.5 Tf 82 ${y} Td ` + toPdfLiteral(line.col2 || 'Designação da Conta (PGC-NIRF)') + ' Tj ET');
        streamOps.push(`BT /F2 7.5 Tf 315 ${y} Td ` + toPdfLiteral(line.col3 || 'Débito (MZN)') + ' Tj ET');
        streamOps.push(`BT /F2 7.5 Tf 400 ${y} Td ` + toPdfLiteral(line.col4 || 'Crédito (MZN)') + ' Tj ET');
        streamOps.push(`BT /F2 7.5 Tf 485 ${y} Td ` + toPdfLiteral(line.col5 || 'Saldo (MZN)') + ' Tj ET');
      } else {
        streamOps.push(`BT /F2 8 Tf 42 ${y} Td ` + toPdfLiteral(line.col1 || 'Código') + ' Tj ET');
        streamOps.push(`BT /F2 8 Tf 90 ${y} Td ` + toPdfLiteral(line.col2 || 'Rubrica Contabilística (PGC-NIRF)') + ' Tj ET');
        streamOps.push(`BT /F2 8 Tf 455 ${y} Td ` + toPdfLiteral(line.col3 || 'Valor (MZN)') + ' Tj ET');
      }
      y -= 18;
      continue;
    }

    if (line.kind === 'ROW') {
      streamOps.push('0.88 0.91 0.94 RG 0.4 w');
      streamOps.push(`36 ${y - 4} 523 0.1 re S`);
      streamOps.push('0.12 0.16 0.23 rg');

      if (columnsMode === 'BALANCETE') {
        const desc = (line.col2 || '').slice(0, 48);
        streamOps.push(`BT /F1 7.5 Tf 42 ${y} Td ` + toPdfLiteral(line.col1 || '') + ' Tj ET');
        streamOps.push(`BT /F1 7.5 Tf 82 ${y} Td ` + toPdfLiteral(desc) + ' Tj ET');
        streamOps.push(`BT /F1 7.5 Tf 315 ${y} Td ` + toPdfLiteral(line.col3 || '') + ' Tj ET');
        streamOps.push(`BT /F1 7.5 Tf 400 ${y} Td ` + toPdfLiteral(line.col4 || '') + ' Tj ET');
        streamOps.push(`BT /F2 7.5 Tf 485 ${y} Td ` + toPdfLiteral(line.col5 || '') + ' Tj ET');
      } else {
        const desc = (line.col2 || '').slice(0, 68);
        streamOps.push(`BT /F1 8 Tf 42 ${y} Td ` + toPdfLiteral(line.col1 || '') + ' Tj ET');
        streamOps.push(`BT /F1 8 Tf 90 ${y} Td ` + toPdfLiteral(desc) + ' Tj ET');
        streamOps.push(`BT /F2 8 Tf 455 ${y} Td ` + toPdfLiteral(line.col3 || '') + ' Tj ET');
      }
      y -= 14;
      continue;
    }

    if (line.kind === 'TOTAL') {
      streamOps.push('0.94 0.96 0.98 rg');
      streamOps.push(`36 ${y - 4} 523 16 re f`);
      streamOps.push('0.06 0.09 0.16 RG 0.8 w');
      streamOps.push(`36 ${y + 12} 523 0.1 re S`);
      streamOps.push('0.06 0.09 0.16 rg');

      if (columnsMode === 'BALANCETE') {
        streamOps.push(`BT /F2 8 Tf 42 ${y} Td ` + toPdfLiteral(line.col1 || '') + ' Tj ET');
        streamOps.push(`BT /F2 8 Tf 82 ${y} Td ` + toPdfLiteral(line.col2 || '') + ' Tj ET');
        streamOps.push(`BT /F2 8 Tf 315 ${y} Td ` + toPdfLiteral(line.col3 || '') + ' Tj ET');
        streamOps.push(`BT /F2 8 Tf 400 ${y} Td ` + toPdfLiteral(line.col4 || '') + ' Tj ET');
        streamOps.push(`BT /F2 8 Tf 485 ${y} Td ` + toPdfLiteral(line.col5 || '') + ' Tj ET');
      } else {
        streamOps.push(`BT /F2 8.5 Tf 42 ${y} Td ` + toPdfLiteral(line.col1 || '') + ' Tj ET');
        streamOps.push(`BT /F2 8.5 Tf 90 ${y} Td ` + toPdfLiteral(line.col2 || '') + ' Tj ET');
        streamOps.push(`BT /F2 8.5 Tf 455 ${y} Td ` + toPdfLiteral(line.col3 || '') + ' Tj ET');
      }
      y -= 18;
      continue;
    }

    if (line.kind === 'SIGNATURE') {
      y -= 12;
      streamOps.push('0.45 0.50 0.58 RG 0.6 w');
      streamOps.push(`48 ${y} 200 0.1 re S`);
      streamOps.push(`330 ${y} 200 0.1 re S`);
      streamOps.push('0.28 0.33 0.41 rg');
      streamOps.push(
        `BT /F1 7.5 Tf 48 ${y - 11} Td ` +
          toPdfLiteral(`A Administração — ${company.shortName}`) +
          ' Tj ET'
      );
      streamOps.push(
        `BT /F1 7.5 Tf 330 ${y - 11} Td ` +
          toPdfLiteral(`Contabilista Certificado (OCAM) — NUIT: ${company.nuit}`) +
          ' Tj ET'
      );
      y -= 24;
    }
  }

  // Footer
  streamOps.push('0.45 0.50 0.58 rg');
  streamOps.push(
    'BT /F1 7.5 Tf 36 32 Td ' +
      toPdfLiteral(
        `Documento processado electronicamente — ${company.name} (NUIT: ${company.nuit}) · ${company.location}`
      ) +
      ' Tj ET'
  );

  const contentStream = streamOps.join('\n');

  // Assemble standard PDF 1.4 objects with WinAnsiEncoding
  const objects: string[] = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /MediaBox [0 0 595 842] /Contents 6 0 R >>\nendobj\n',
    '4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>\nendobj\n',
    '5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>\nendobj\n',
    `6 0 obj\n<< /Length ${contentStream.length} >>\nstream\n${contentStream}\nendstream\nendobj\n`,
  ];

  let pdfString = '%PDF-1.4\n';
  const offsets: number[] = [0];

  for (const obj of objects) {
    offsets.push(pdfString.length);
    pdfString += obj;
  }

  const xrefStart = pdfString.length;
  pdfString += `xref\n0 ${objects.length + 1}\n`;
  pdfString += '0000000000 65535 f \n';
  for (let i = 1; i <= objects.length; i++) {
    pdfString += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdfString += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`;

  const bytes = new Uint8Array(pdfString.length);
  for (let i = 0; i < pdfString.length; i++) {
    bytes[i] = pdfString.charCodeAt(i) & 0xff;
  }
  return bytes;
}

/**
 * Generates an official Mozambican PGC-NIRF PDF for the Trial Balance (Balancete)
 */
export function buildTrialBalancePdfBytes(
  company: CompanyProfile,
  accounts: AccountItem[],
  emissionDate: string = '2026-11-03'
): Uint8Array {
  let totalDebits = '0.0000';
  let totalCredits = '0.0000';
  for (const acc of accounts) {
    totalDebits = addMoney(totalDebits, acc.debitTotal);
    totalCredits = addMoney(totalCredits, acc.creditTotal);
  }
  const isBalanced = totalDebits === totalCredits;

  const lines: PdfReportLine[] = [
    {
      kind: 'TABLE_HEADER',
      col1: 'Código',
      col2: 'Designação da Conta (PGC-NIRF)',
      col3: 'Débito (MZN)',
      col4: 'Crédito (MZN)',
      col5: 'Saldo (MZN)',
    },
  ];

  for (const acc of accounts) {
    lines.push({
      kind: 'ROW',
      col1: acc.code,
      col2: `${acc.name} [${acc.accountType}]`,
      col3: formatCurrencyDisplay(acc.debitTotal, 'MZN').replace('MZN ', ''),
      col4: formatCurrencyDisplay(acc.creditTotal, 'MZN').replace('MZN ', ''),
      col5: formatCurrencyDisplay(acc.netBalance, 'MZN').replace('MZN ', ''),
    });
  }

  lines.push({ kind: 'SPACER' });
  lines.push({
    kind: 'TOTAL',
    col1: 'TOTAL',
    col2: `Balancete ${isBalanced ? 'Balanceado' : 'Desbalanceado'} (${accounts.length} Contas PGC-NIRF)`,
    col3: formatCurrencyDisplay(totalDebits, 'MZN').replace('MZN ', ''),
    col4: formatCurrencyDisplay(totalCredits, 'MZN').replace('MZN ', ''),
    col5: isBalanced ? 'OK' : 'DIF',
  });
  lines.push({ kind: 'SIGNATURE' });

  return buildStatutoryPdfBytes({
    company,
    reportTitle: `BALANCETE GERAL DE VERIFICAÇÃO (PGC-NIRF) — ${company.shortName.toUpperCase()}`,
    reportSubtitle: `Entidade: ${company.name}  |  NUIT: ${company.nuit}`,
    emissionDate,
    lines,
    columnsMode: 'BALANCETE',
  });
}

/**
 * Generates an official Mozambican PGC-NIRF PDF for the Income Statement (DRE)
 */
export function buildDrePdfBytes(
  company: CompanyProfile,
  reports: FinancialReportsData,
  basis: 'ACCRUAL' | 'CASH' = 'ACCRUAL',
  emissionDate: string = '2026-11-03'
): Uint8Array {
  const activeDre: IncomeStatementData =
    basis === 'ACCRUAL' ? reports.accrualIncomeStatement : reports.cashIncomeStatement;
  const basisLabel =
    basis === 'ACCRUAL'
      ? 'Regime de Acréscimo (PGC-NIRF)'
      : 'Regime de Caixa (Tesouraria)';

  const lines: PdfReportLine[] = [
    {
      kind: 'TABLE_HEADER',
      col1: 'Código',
      col2: 'Rubrica / Natureza Contabilística (PGC-NIRF)',
      col3: 'Montante (MZN)',
    },
    {
      kind: 'SECTION',
      col1: '1. RENDIMENTOS E GANHOS OPERACIONAIS (CLASSE 4 PGC-NIRF)',
    },
  ];

  for (const rev of activeDre.revenueItems) {
    lines.push({
      kind: 'ROW',
      col1: rev.code,
      col2: rev.name,
      col3: formatCurrencyDisplay(rev.amount, 'MZN'),
    });
  }

  lines.push({
    kind: 'TOTAL',
    col1: 'SUB-4',
    col2: 'Total de Rendimentos Operacionais (A)',
    col3: formatCurrencyDisplay(activeDre.totalRevenue, 'MZN'),
  });

  lines.push({ kind: 'SPACER' });
  lines.push({
    kind: 'SECTION',
    col1: '2. GASTOS E PERDAS OPERACIONAIS E FINANCEIROS (CLASSE 5 PGC-NIRF)',
  });

  for (const exp of activeDre.expenseItems) {
    lines.push({
      kind: 'ROW',
      col1: exp.code,
      col2: exp.name,
      col3: `(${formatCurrencyDisplay(exp.amount, 'MZN')})`,
    });
  }

  lines.push({
    kind: 'TOTAL',
    col1: 'SUB-5',
    col2: 'Total de Gastos Operacionais (B)',
    col3: `(${formatCurrencyDisplay(activeDre.totalExpense, 'MZN')})`,
  });

  lines.push({ kind: 'SPACER' });
  lines.push({
    kind: 'TOTAL',
    col1: 'DRE',
    col2: `RESULTADO LÍQUIDO DO PERÍODO (A - B) — ${company.shortName}`,
    col3: formatCurrencyDisplay(activeDre.netIncome, 'MZN'),
  });

  lines.push({ kind: 'SPACER' });
  lines.push({
    kind: 'SECTION',
    col1: '3. SÍNTESE DE TESOURARIA E FLUXOS DE CAIXA REALIZADOS',
  });
  lines.push({
    kind: 'ROW',
    col1: 'CF-01',
    col2: 'Recebimentos Operacionais de Clientes (Inflows)',
    col3: `+${formatCurrencyDisplay(reports.cashFlowStatement.operatingInflows, 'MZN')}`,
  });
  lines.push({
    kind: 'ROW',
    col1: 'CF-02',
    col2: 'Pagamentos a Fornecedores e Pessoal (Outflows)',
    col3: `-${formatCurrencyDisplay(reports.cashFlowStatement.operatingOutflows, 'MZN')}`,
  });
  lines.push({
    kind: 'TOTAL',
    col1: 'CAIXA',
    col2: 'Disponibilidades Finais em Caixa e Bancos (Millennium bim & Standard Bank)',
    col3: formatCurrencyDisplay(reports.cashFlowStatement.totalEndingCash, 'MZN'),
  });

  lines.push({ kind: 'SIGNATURE' });

  return buildStatutoryPdfBytes({
    company,
    reportTitle: `DEMONSTRAÇÃO DE RESULTADOS (DRE) — ${company.shortName.toUpperCase()}`,
    reportSubtitle: `Entidade: ${company.name}  |  NUIT: ${company.nuit}  |  ${basisLabel}`,
    emissionDate,
    lines,
    columnsMode: 'DRE',
  });
}

/**
 * Generates an official Mozambican Invoice / Comprovativo PDF (AR or AP)
 * with mandatory Company Name and NUIT header.
 */
export function buildInvoicePdfBytes(
  company: CompanyProfile,
  invoice: PayableInvoiceItem | ReceivableInvoiceItem,
  kind: 'AR' | 'AP',
  emissionDate: string = '2026-11-03'
): Uint8Array {
  const counterparty =
    kind === 'AR'
      ? (invoice as ReceivableInvoiceItem).customerName
      : (invoice as PayableInvoiceItem).vendorName;
  const settledAmount =
    kind === 'AR'
      ? (invoice as ReceivableInvoiceItem).receivedAmount
      : (invoice as PayableInvoiceItem).paidAmount;
  const openBalance = subtractMoney(invoice.originalAmount, settledAmount);

  const lines: PdfReportLine[] = [
    {
      kind: 'TABLE_HEADER',
      col1: 'Ref / Código',
      col2: 'Descrição do Documento Fiscal / Detalhe Contabilístico',
      col3: 'Montante (MZN)',
    },
    {
      kind: 'SECTION',
      col1:
        kind === 'AR'
          ? '1. DADOS DA FACTURA EMITIDA AO CLIENTE (CONTAS A RECEBER - AR)'
          : '1. DADOS DA FACTURA DE FORNECEDOR REGISTADA (CONTAS A PAGAR - AP)',
    },
    {
      kind: 'ROW',
      col1: 'DOC-NUM',
      col2: `Número do Documento: ${invoice.invoiceNumber}`,
      col3: formatCurrencyDisplay(invoice.originalAmount, 'MZN'),
    },
    {
      kind: 'ROW',
      col1: kind === 'AR' ? 'CLIENTE' : 'FORNEC',
      col2: `${kind === 'AR' ? 'Cliente / Entidade Facturada' : 'Fornecedor / Credor'}: ${counterparty}`,
      col3: invoice.status,
    },
    {
      kind: 'ROW',
      col1: 'DATAS',
      col2: `Emissão: ${invoice.issueDate}  |  Vencimento: ${invoice.dueDate}  |  Pronto Pagamento: ${invoice.earlyDiscountDate || 'N/A'}`,
      col3: invoice.currency,
    },
    {
      kind: 'ROW',
      col1: 'CC-PGC',
      col2: `Centro de Custo: ${invoice.costCenterCode} — ${invoice.costCenterName}`,
      col3: formatCurrencyDisplay(invoice.originalAmount, 'MZN'),
    },
    { kind: 'SPACER' },
    {
      kind: 'SECTION',
      col1: '2. POSIÇÃO DE LIQUIDAÇÃO E SALDO EM ABERTO (METICAL - MZN)',
    },
    {
      kind: 'ROW',
      col1: 'VAL-ORIG',
      col2: 'Valor Total Original da Factura (MZN)',
      col3: formatCurrencyDisplay(invoice.originalAmount, 'MZN'),
    },
    {
      kind: 'ROW',
      col1: 'VAL-LIQ',
      col2: kind === 'AR' ? 'Montante Já Recebido (MZN)' : 'Montante Já Pago (MZN)',
      col3: formatCurrencyDisplay(settledAmount, 'MZN'),
    },
    {
      kind: 'TOTAL',
      col1: 'SALDO',
      col2: `SALDO PENDENTE EM ABERTO (${invoice.status})`,
      col3: formatCurrencyDisplay(openBalance, 'MZN'),
    },
    { kind: 'SPACER' },
    {
      kind: 'SECTION',
      col1: '3. COORDENADAS BANCÁRIAS OFICIAIS PARA LIQUIDAÇÃO (MOÇAMBIQUE)',
    },
    {
      kind: 'ROW',
      col1: 'BIM-1010',
      col2: `Millennium bim — ${company.name} (Conta MZN)`,
      col3: 'MZN',
    },
    {
      kind: 'ROW',
      col1: 'SBM-1020',
      col2: `Standard Bank Moçambique — ${company.name} (Conta MZN)`,
      col3: 'MZN',
    },
    { kind: 'SIGNATURE' },
  ];

  return buildStatutoryPdfBytes({
    company,
    reportTitle:
      kind === 'AR'
        ? `FACTURA COMERCIAL ${invoice.invoiceNumber} — ${company.shortName.toUpperCase()}`
        : `COMPROVATIVO DE FACTURA ${invoice.invoiceNumber} — ${company.shortName.toUpperCase()}`,
    reportSubtitle: `Emitente: ${company.name}  |  NUIT: ${company.nuit}  |  Contraparte: ${counterparty}`,
    emissionDate,
    lines,
    columnsMode: 'DRE',
  });
}

/**
 * Triggers a direct file download in the browser without using window.open popups.
 */
export function triggerFileDownload(
  content: string | Uint8Array,
  filename: string,
  mimeType: string
): void {
  const blob =
    typeof content === 'string'
      ? new Blob([content], { type: mimeType })
      : new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
