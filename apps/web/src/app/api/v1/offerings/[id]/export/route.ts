import { canManageOffering, loadCurrentScope, UnauthorizedError } from '@/lib/authorization';
import { logApiError } from '@/lib/api-logging';
import { rateLimit } from '@/lib/rateLimit';
import { sanitizeSpreadsheetCell } from '@/lib/spreadsheet-safety';
import { db } from '@talora/database';
import * as ExcelJS from 'exceljs';
import { NextRequest, NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const scopeHeader = req.headers.get('x-user-scope');
    if (!scopeHeader) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const scope = await loadCurrentScope(scopeHeader);
    const { id: offeringId } = await params;

    if (!(await canManageOffering(scope, offeringId))) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const isRep = scope.roles.some(
      role => role.role === 'CLASS_REPRESENTATIVE' || role.role === 'PLATFORM_ADMIN'
    );
    if (!isRep) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

    const rl = await rateLimit(`export-roster:${scope.userId}`, 5, 60 * 60 * 1000);
    if (!rl.success) {
      return NextResponse.json(
        { error: 'Too many export requests. Please try again later.' },
        {
          status: 429,
          headers: { 'Retry-After': String(Math.max(1, Math.ceil((rl.reset - Date.now()) / 1000))) },
        },
      );
    }

    const offering = await db.courseOffering.findUnique({
      where: { id: offeringId },
      include: { unit: true, class: true },
    });

    if (!offering) return NextResponse.json({ error: 'Offering not found' }, { status: 404 });

    const rosterUsers = await db.user.findMany({
      where: {
        OR: [
          { enrollments: { some: { offeringId, status: 'ACTIVE' } } },
          { memberships: { some: { offeringId, archivedAt: null, group: { status: { not: 'ARCHIVED' } } } } },
        ],
      },
      select: {
        fullName: true,
        studentNumber: true,
        registrationNumber: true,
        email: true,
        memberships: {
          where: { offeringId, archivedAt: null, group: { status: { not: 'ARCHIVED' } } },
          select: { group: { select: { name: true } } },
        },
      },
    });

    const students = rosterUsers.map(user => ({
      fullName: user.fullName,
      studentNumber: user.studentNumber || '',
      registrationNumber: user.registrationNumber || '',
      email: user.email,
      group: user.memberships[0]?.group?.name || 'Unassigned',
    }));

    // Alphabetical sort by full name before neutralizing formula prefixes
    students.sort((a, b) => a.fullName.localeCompare(b.fullName));

    const workbook = new ExcelJS.Workbook();
    const worksheet = workbook.addWorksheet('Class Roster');

    worksheet.columns = [
      { header: 'Full Name', key: 'fullName', width: 35 },
      { header: 'Student Number', key: 'studentNumber', width: 20 },
      { header: 'Registration Number', key: 'registrationNumber', width: 25 },
      { header: 'Email', key: 'email', width: 35 },
      { header: 'Group', key: 'group', width: 20 },
    ];

    worksheet.getRow(1).eachCell(cell => {
      cell.font = { bold: true };
      cell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FFEEEEEE' },
      };
      cell.border = {
        top: { style: 'thin' },
        left: { style: 'thin' },
        bottom: { style: 'thin' },
        right: { style: 'thin' },
      };
      cell.alignment = { vertical: 'middle', horizontal: 'center' };
    });

    students.forEach(student => {
      worksheet.addRow({
        fullName: sanitizeSpreadsheetCell(student.fullName),
        studentNumber: sanitizeSpreadsheetCell(student.studentNumber),
        registrationNumber: sanitizeSpreadsheetCell(student.registrationNumber),
        email: sanitizeSpreadsheetCell(student.email),
        group: sanitizeSpreadsheetCell(student.group),
      });
    });

    worksheet.eachRow((row, rowNumber) => {
      if (rowNumber > 1) {
        row.eachCell(cell => {
          cell.border = {
            top: { style: 'thin' },
            left: { style: 'thin' },
            bottom: { style: 'thin' },
            right: { style: 'thin' },
          };
        });
      }
    });

    const buffer = await workbook.xlsx.writeBuffer();

    await db.auditLog.create({
      data: {
        userId: scope.userId,
        action: 'ROSTER_EXPORTED',
        details: JSON.stringify({ offeringId }),
      },
    });

    const unitCode = offering.unit.code.replace(/[^a-zA-Z0-9]/g, '_');
    const filename = `class_roster_${unitCode}.xlsx`;

    return new NextResponse(buffer, {
      status: 200,
      headers: {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename="${filename}"`,
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch (err: unknown) {
    if (err instanceof UnauthorizedError) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    logApiError('Roster export failed', err, { request: req, module: 'Exports', action: 'EXPORT_ROSTER' });
    return NextResponse.json({ error: 'Unable to export roster' }, { status: 500 });
  }
}
