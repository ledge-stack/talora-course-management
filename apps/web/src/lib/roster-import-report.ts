import type { ImportResult } from './roster-import-response';

function csvCell(value: unknown): string {
  const text = typeof value === 'string' || typeof value === 'number' ? String(value) : '';
  // Spreadsheet programs may interpret leading whitespace followed by these characters as formulas.
  let first = 0;
  while (first < text.length && (text.charCodeAt(first) <= 32 || /\s/.test(text[first]))) first++;
  const startsWithControl = text.length > 0 && text.charCodeAt(0) < 32;
  const startsWithFormula = first < text.length && '=+-@'.includes(text[first]);
  const safe = startsWithControl || startsWithFormula ? `'${text}` : text;
  return `"${safe.replace(/"/g, '""')}"`;
}

/** Export only the fields needed to identify and correct a row. */
export function createImportIssueReport(details: ImportResult['details']): string {
  const lines: unknown[][] = [ ['Name', 'Student number', 'Registration number', 'Error', 'Warning'] ];
  for (const detail of details) {
    if (!detail.error && !detail.warning) continue;
    lines.push([detail.row.fullName, detail.row.studentNumber, detail.row.registrationNumber, detail.error, detail.warning]);
  }
  return lines.map(line => line.map(csvCell).join(',')).join('\r\n') + '\r\n';
}
