export type ImportResultDetail = {
  rowNumber?: number;
  row: Record<string, unknown>;
  error?: string;
  warning?: string;
};

export type ImportResult = {
  enrolled: number;
  updated: number;
  unchanged: number;
  errors: number;
  details: ImportResultDetail[];
};

export async function readImportResult(response: Response): Promise<ImportResult> {
  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const error = payload && typeof payload === 'object' && 'error' in payload ? payload.error : null;
    throw new Error(typeof error === 'string' && error ? error : 'The server could not complete the import.');
  }
  const data = payload && typeof payload === 'object' && 'data' in payload ? payload.data : null;
  if (!data || typeof data !== 'object') throw new Error('The server response could not be confirmed.');
  const result = data as Record<string, unknown>;
  if (
    !['enrolled', 'updated', 'unchanged', 'errors'].every(key => Number.isInteger(result[key]) && (result[key] as number) >= 0) ||
    !Array.isArray(result.details) ||
    !result.details.every(item =>
      item &&
      typeof item === 'object' &&
      item.row &&
      typeof item.row === 'object' &&
      (item.rowNumber === undefined || (Number.isInteger(item.rowNumber) && (item.rowNumber as number) >= 1)) &&
      (item.error === undefined || typeof item.error === 'string') &&
      (item.warning === undefined || typeof item.warning === 'string'),
    )
  ) {
    throw new Error('The server response could not be confirmed.');
  }
  return result as ImportResult;
}
