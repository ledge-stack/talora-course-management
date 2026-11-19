const DANGEROUS_CELL_PREFIX = /^[=+\-@\t\r]/;

/**
 * Neutralizes spreadsheet formula injection (CSV/XLSX) by prefixing an apostrophe
 * whenever a cell value (or its trimmed leading form) begins with a formula trigger.
 */
export function sanitizeSpreadsheetCell(value: string | null | undefined): string {
  if (value === null || value === undefined) return '';
  const text = String(value);
  if (!text) return '';
  if (DANGEROUS_CELL_PREFIX.test(text) || DANGEROUS_CELL_PREFIX.test(text.trimStart())) {
    return `'${text}`;
  }
  return text;
}
