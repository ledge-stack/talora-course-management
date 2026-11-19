import { describe, expect, it } from 'vitest';
import { readImportResult } from '../lib/roster-import-response';

const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status, headers: { 'content-type': 'application/json' } });
describe('roster import responses', () => {
  it('returns confirmed results, including partial row errors and optional row numbers', async () => {
    const data = { enrolled: 1, updated: 0, unchanged: 2, errors: 1, details: [{ rowNumber: 2, row: { fullName: 'Sample' }, error: 'Invalid row' }] };
    expect(await readImportResult(json({ data }))).toEqual(data);
  });
  it('does not treat an unsuccessful server response as results', async () => {
    await expect(readImportResult(json({ error: 'File is too large' }, 413))).rejects.toThrow('File is too large');
  });
  it.each([
    { data: null },
    { data: { enrolled: 1, updated: 0, unchanged: 0, errors: 0, details: [null] } },
    { data: { enrolled: -1, updated: 0, unchanged: 0, errors: 0, details: [] } },
    { data: { enrolled: 1, updated: 0, unchanged: 0, errors: 1, details: [{ rowNumber: 0, row: { fullName: 'Sample' }, error: 'Invalid row' }] } },
    { data: { enrolled: 1, updated: 0, unchanged: 0, errors: 1, details: [{ rowNumber: '2', row: { fullName: 'Sample' }, error: 'Invalid row' }] } },
  ])('rejects an unconfirmed result', async payload => {
    await expect(readImportResult(json(payload))).rejects.toThrow('could not be confirmed');
  });
});
