import ExcelJS from 'exceljs';
import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockRateLimit = vi.hoisted(() => vi.fn());

vi.mock('@/lib/rateLimit', () => ({
  rateLimit: mockRateLimit,
}));

vi.mock('@talora/database', () => ({
  db: {
    courseOffering: { findUnique: vi.fn() },
    user: { findMany: vi.fn() },
    auditLog: { create: vi.fn() },
  },
}));

vi.mock('@/lib/authorization', () => ({
  canManageOffering: vi.fn(),
  loadCurrentScope: vi.fn(),
  UnauthorizedError: class UnauthorizedError extends Error {},
}));

import { canManageOffering, loadCurrentScope } from '@/lib/authorization';
import { sanitizeSpreadsheetCell } from '@/lib/spreadsheet-safety';
import { db } from '@talora/database';
import { GET as exportRoster } from '../app/api/v1/offerings/[id]/export/route';
import { GET as exportGroups } from '../app/api/v1/offerings/[id]/groups/export/route';

const makeRequest = (withScope = true) =>
  new NextRequest('https://talora.test/api/v1/offerings/offering-1/export', {
    headers: withScope ? { 'x-user-scope': 'trusted-scope' } : {},
  });

const repScope = {
  userId: 'rep-1',
  sessionVersion: 1,
  roles: [{ role: 'CLASS_REPRESENTATIVE', classId: 'class-1' }],
};

describe('spreadsheet-safety', () => {
  it('neutralizes formula triggers while preserving normal text and nulls', () => {
    expect(sanitizeSpreadsheetCell('=SUM(A1)')).toBe("'=SUM(A1)");
    expect(sanitizeSpreadsheetCell("+cmd|' /C calc'!A0")).toBe("'+cmd|' /C calc'!A0");
    expect(sanitizeSpreadsheetCell('-2+3')).toBe("'-2+3");
    expect(sanitizeSpreadsheetCell('@SUM(1+1)')).toBe("'@SUM(1+1)");
    expect(sanitizeSpreadsheetCell('\t=1+1')).toBe("'\t=1+1");
    expect(sanitizeSpreadsheetCell('\r+1')).toBe("'\r+1");
    expect(sanitizeSpreadsheetCell('  =1+1')).toBe("'  =1+1");
    expect(sanitizeSpreadsheetCell('Amina Nakato')).toBe('Amina Nakato');
    expect(sanitizeSpreadsheetCell('2100700001')).toBe('2100700001');
    expect(sanitizeSpreadsheetCell('')).toBe('');
    expect(sanitizeSpreadsheetCell(null)).toBe('');
    expect(sanitizeSpreadsheetCell(undefined)).toBe('');
  });
});

describe('offering export endpoints', () => {
  beforeEach(() => {
    mockRateLimit.mockResolvedValue({ success: true, limit: 5, remaining: 4, reset: Date.now() + 3600_000 });
    vi.clearAllMocks();
    vi.mocked(loadCurrentScope).mockResolvedValue(repScope as never);
    vi.mocked(canManageOffering).mockResolvedValue(true);
    vi.mocked(db.courseOffering.findUnique).mockResolvedValue({
      id: 'offering-1',
      unit: { code: 'CSC 2100' },
      class: { id: 'class-1' },
    } as never);
    vi.mocked(db.auditLog.create).mockResolvedValue({ id: 'audit-1' } as never);
    vi.mocked(db.user.findMany).mockResolvedValue([
      {
        fullName: '=HYPERLINK("https://evil.example","Click")',
        studentNumber: '2400700001',
        registrationNumber: '24/U/0001/PS',
        email: '+student@example.edu',
        memberships: [{ group: { name: '@Group1' } }],
      },
      {
        fullName: 'Synthetic Student',
        studentNumber: '2400700002',
        registrationNumber: '24/U/0002/PS',
        email: 'synthetic2@example.edu',
        memberships: [],
      },
    ] as never);
  });

  it('rejects unauthenticated and unauthorized callers on both export routes', async () => {
    expect((await exportRoster(makeRequest(false), { params: Promise.resolve({ id: 'offering-1' }) })).status).toBe(401);
    expect((await exportGroups(makeRequest(false), { params: Promise.resolve({ id: 'offering-1' }) })).status).toBe(401);

    vi.mocked(canManageOffering).mockResolvedValue(false);
    expect((await exportRoster(makeRequest(), { params: Promise.resolve({ id: 'offering-1' }) })).status).toBe(403);
    expect((await exportGroups(makeRequest(), { params: Promise.resolve({ id: 'offering-1' }) })).status).toBe(403);
    expect(db.user.findMany).not.toHaveBeenCalled();

    vi.mocked(canManageOffering).mockResolvedValue(true);
    vi.mocked(db.courseOffering.findUnique).mockResolvedValue(null);
    expect((await exportRoster(makeRequest(), { params: Promise.resolve({ id: 'missing' }) })).status).toBe(404);
    expect((await exportGroups(makeRequest(), { params: Promise.resolve({ id: 'missing' }) })).status).toBe(404);
  });

  it('exports separate identifiers, sanitizes formulas, excludes archived groups, and sets security headers for roster export', async () => {
    const response = await exportRoster(makeRequest(), { params: Promise.resolve({ id: 'offering-1' }) });
    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(response.headers.get('X-Content-Type-Options')).toBe('nosniff');

    expect(db.user.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          OR: [
            { enrollments: { some: { offeringId: 'offering-1', status: 'ACTIVE' } } },
            { memberships: { some: { offeringId: 'offering-1', archivedAt: null, group: { status: { not: 'ARCHIVED' } } } } },
          ],
        },
        select: expect.objectContaining({
          memberships: {
            where: { offeringId: 'offering-1', archivedAt: null, group: { status: { not: 'ARCHIVED' } } },
            select: { group: { select: { name: true } } },
          },
        }),
      })
    );

    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(await response.arrayBuffer());
    const sheet = workbook.getWorksheet('Class Roster');
    expect(sheet).toBeDefined();

    const headers = [1, 2, 3, 4, 5].map(col => sheet!.getRow(1).getCell(col).value);
    expect(headers).toEqual(['Full Name', 'Student Number', 'Registration Number', 'Email', 'Group']);

    const row2 = [1, 2, 3, 4, 5].map(col => sheet!.getRow(2).getCell(col).value);
    expect(row2).toEqual([
      '\'=HYPERLINK("https://evil.example","Click")',
      '2400700001',
      '24/U/0001/PS',
      "'+student@example.edu",
      "'@Group1",
    ]);

    const row3 = [1, 2, 3, 4, 5].map(col => sheet!.getRow(3).getCell(col).value);
    expect(row3).toEqual(['Synthetic Student', '2400700002', '24/U/0002/PS', 'synthetic2@example.edu', 'Unassigned']);

    expect(db.auditLog.create).toHaveBeenCalledWith({
      data: {
        userId: 'rep-1',
        action: 'ROSTER_EXPORTED',
        details: JSON.stringify({ offeringId: 'offering-1' }),
      },
    });
  });

  it('exports group roster with formula neutralization, separate identifiers, and archived-group exclusion', async () => {
    const response = await exportGroups(makeRequest(), { params: Promise.resolve({ id: 'offering-1' }) });
    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(response.headers.get('X-Content-Type-Options')).toBe('nosniff');

    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(await response.arrayBuffer());
    const sheet = workbook.getWorksheet('Groups Roster');
    expect(sheet).toBeDefined();

    const headers = [1, 2, 3, 4].map(col => sheet!.getRow(1).getCell(col).value);
    expect(headers).toEqual(['Group', 'Full Name', 'Student Number', 'Registration Number']);

    const row2 = [1, 2, 3, 4].map(col => sheet!.getRow(2).getCell(col).value);
    expect(row2).toEqual([
      "'@Group1",
      '\'=HYPERLINK("https://evil.example","Click")',
      '2400700001',
      '24/U/0001/PS',
    ]);

    expect(db.auditLog.create).toHaveBeenCalledWith({
      data: {
        userId: 'rep-1',
        action: 'ROSTER_GROUPS_EXPORTED',
        details: JSON.stringify({ offeringId: 'offering-1' }),
      },
    });
  });

  it('masks internal errors on unexpected database failures', async () => {
    vi.mocked(db.user.findMany).mockRejectedValue(new Error('postgres secret connection error'));
    const response = await exportRoster(makeRequest(), { params: Promise.resolve({ id: 'offering-1' }) });
    expect(response.status).toBe(500);
    const body = await response.json();
    expect(JSON.stringify(body)).not.toContain('postgres secret');
  });
});
