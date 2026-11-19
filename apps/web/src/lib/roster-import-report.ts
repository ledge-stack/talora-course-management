import { sanitizeSpreadsheetCell } from './spreadsheet-safety';
import type { ImportResultDetail } from './roster-import-response';

const CSV_HEADER = 'Severity,Row,Full Name,Student Number,Registration Number,Group Name,Message';

function readRowField(row: Record<string, unknown>, key: string): string {
  const value = row[key];
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return '';
}

/**
 * Escapes and quotes a CSV field after neutralizing leading spreadsheet formula triggers.
 */
export function formatCsvField(value: unknown): string {
  const raw = value === null || value === undefined ? '' : String(value);
  const safe = sanitizeSpreadsheetCell(raw);
  return `"${safe.replace(/"/g, '""')}"`;
}

/**
 * Builds an RFC 4180 CSV issue report for row errors and warnings using only minimal identifiers.
 */
export function buildRosterImportIssueReportCsv(details: ImportResultDetail[]): string {
  const issueRows = details.filter(item => {
    const hasError = typeof item.error === 'string' && item.error.trim().length > 0;
    const hasWarning = typeof item.warning === 'string' && item.warning.trim().length > 0;
    return hasError || hasWarning;
  });

  if (issueRows.length === 0) return '';

  const lines = [CSV_HEADER];
  for (const item of issueRows) {
    const hasError = typeof item.error === 'string' && item.error.trim().length > 0;
    const severity = hasError ? 'Error' : 'Warning';
    const message = hasError ? item.error! : (item.warning ?? '');
    const rowNumber = typeof item.rowNumber === 'number' && Number.isInteger(item.rowNumber) && item.rowNumber >= 1
      ? String(item.rowNumber)
      : '';
    const fields = [
      severity,
      rowNumber,
      readRowField(item.row, 'fullName'),
      readRowField(item.row, 'studentNumber'),
      readRowField(item.row, 'registrationNumber'),
      readRowField(item.row, 'groupName'),
      message,
    ];
    lines.push(fields.map(formatCsvField).join(','));
  }

  return `${lines.join('\r\n')}\r\n`;
}

export function buildRosterImportIssueReportFilename(phase: 'simulation' | 'final', offeringCode?: string): string {
  const slug = offeringCode
    ? offeringCode.toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '')
    : '';
  return slug
    ? `roster-import-${phase}-issues-${slug}.csv`
    : `roster-import-${phase}-issues.csv`;
}
