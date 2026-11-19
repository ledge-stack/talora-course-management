import { describe, expect, it } from 'vitest';
import {
  buildRosterImportIssueReportCsv,
  buildRosterImportIssueReportFilename,
  formatCsvField,
} from '../lib/roster-import-report';

describe('roster import issue CSV report', () => {
  it('returns an empty string when no errors or warnings exist', () => {
    expect(buildRosterImportIssueReportCsv([])).toBe('');
    expect(buildRosterImportIssueReportCsv([{ row: { fullName: 'Sample Student' } }])).toBe('');
  });

  it('includes errors and warnings with expected header and CRLF line endings', () => {
    const csv = buildRosterImportIssueReportCsv([
      {
        rowNumber: 2,
        row: {
          fullName: 'Alice Sample',
          studentNumber: '2400701111',
          registrationNumber: '24/U/1111',
          groupName: 'Group 1',
        },
        error: 'Duplicate student number in file.',
      },
      {
        rowNumber: 3,
        row: {
          fullName: 'Bob Example',
          studentNumber: '2400702222',
          groupName: 'Group 2',
        },
        warning: "Moved from previous group to 'Group 2'.",
      },
    ]);

    expect(csv).toBe(
      'Severity,Row,Full Name,Student Number,Registration Number,Group Name,Message\r\n' +
        '"Error","2","Alice Sample","2400701111","24/U/1111","Group 1","Duplicate student number in file."\r\n' +
        '"Warning","3","Bob Example","2400702222","","Group 2","Moved from previous group to \'Group 2\'."\r\n',
    );
  });

  it('quotes special characters including commas, quotes, embedded newlines, and unicode', () => {
    expect(formatCsvField('Last, "First"\nSecond line · José')).toBe(
      '"Last, ""First""\nSecond line · José"',
    );

    const csv = buildRosterImportIssueReportCsv([
      {
        rowNumber: 5,
        row: {
          fullName: 'O\'Connor, "Ada"',
          studentNumber: '2400703333',
          groupName: 'Team A, East',
        },
        error: 'Line 1\r\nLine 2 with "quotes"',
      },
    ]);

    expect(csv).toContain('"O\'Connor, ""Ada"""');
    expect(csv).toContain('"Team A, East"');
    expect(csv).toContain('"Line 1\r\nLine 2 with ""quotes"""');
  });

  it('neutralizes formula-like inputs in row fields and messages', () => {
    const csv = buildRosterImportIssueReportCsv([
      {
        rowNumber: 4,
        row: {
          fullName: '=CMD|" /C calc"!A0',
          studentNumber: '+2400704444',
          registrationNumber: '-24/U/4444',
          groupName: '  @SUM(A1:A2)',
        },
        error: '\t=HYPERLINK("http://example.invalid")',
      },
      {
        rowNumber: 6,
        row: {
          fullName: 'Safe Name',
          studentNumber: '2400705555',
        },
        warning: '\r+Check row',
      },
    ]);

    expect(csv).toContain('"\'=CMD|"" /C calc""!A0"');
    expect(csv).toContain('"\'+2400704444"');
    expect(csv).toContain('"\'-24/U/4444"');
    expect(csv).toContain('"\'  @SUM(A1:A2)"');
    expect(csv).toContain('"\'\t=HYPERLINK(""http://example.invalid"")"');
    expect(csv).toContain('"\'\r+Check row"');
  });

  it('minimizes exported fields by omitting contact emails, phones, and extraneous row keys', () => {
    const csv = buildRosterImportIssueReportCsv([
      {
        rowNumber: 2,
        row: {
          fullName: 'Synthetic Student',
          studentNumber: '2400709999',
          email: 'private-contact@example.test',
          phoneNumber: '+256700000999',
          secretNote: 'should not leak',
        },
        error: 'Missing email.',
      },
    ]);

    expect(csv).not.toContain('private-contact@example.test');
    expect(csv).not.toContain('+256700000999');
    expect(csv).not.toContain('should not leak');
  });

  it('builds sanitized report filenames for simulation and final results', () => {
    expect(buildRosterImportIssueReportFilename('simulation', 'CSC 2200!')).toBe(
      'roster-import-simulation-issues-csc-2200.csv',
    );
    expect(buildRosterImportIssueReportFilename('final')).toBe(
      'roster-import-final-issues.csv',
    );
  });
});
