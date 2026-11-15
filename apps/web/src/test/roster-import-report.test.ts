import { describe, expect, it } from 'vitest';
import { createImportIssueReport } from '../lib/roster-import-report';

describe('roster import issue report', () => {
  it('quotes CSV fields, neutralizes formulas, and excludes unrelated personal data', () => {
    const csv = createImportIssueReport([{ row: { fullName: 'A, "B"', studentNumber: ' =1+2', registrationNumber: '@formula', email: 'private@example.invalid' }, error: 'Fix\nthis', warning: '+warning' }]);
    expect(csv).toContain('"A, ""B""","\' =1+2","\'@formula","Fix\nthis","\'+warning"');
    expect(csv).not.toContain('private@example.invalid');
  });
  it('omits rows without an error or warning and handles missing fields', () => {
    const csv = createImportIssueReport([{ row: { fullName: 'ignored' } }, { row: {}, error: 'Missing name' }]);
    expect(csv).not.toContain('ignored');
    expect(csv).toContain('"","","","Missing name",""');
  });
});
