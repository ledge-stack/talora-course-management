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

    const rl = await rateLimit(`export-groups:${scope.userId}`, 5, 60 * 60 * 1000);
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
      group: user.memberships[0]?.group?.name || 'Unassigned',
    }));

    // Sort by group name (natural numeric sort), then by full name
    students.sort((a, b) => {
      const groupCompare = a.group.localeCompare(b.group, undefined, { numeric: true, sensitivity: 'base' });
      if (groupCompare !== 0) return groupCompare;
      return a.fullName.localeCompare(b.fullName);
    });

    const groupedStudents: Record<string, typeof students> = {};
    for (const student of students) {
      if (!groupedStudents[student.group]) {
        groupedStudents[student.group] = [];
      }
      groupedStudents[student.group].push(student);
    }

    const workbook = new ExcelJS.Workbook();
    const worksheet = workbook.addWorksheet('Groups Roster');

    worksheet.columns = [
      { header: 'Group', key: 'group', width: 25 },
      { header: 'Full Name', key: 'fullName', width: 35 },
      { header: 'Student Number', key: 'studentNumber', width: 20 },
      { header: 'Registration Number', key: 'registrationNumber', width: 25 },
    ];

    worksheet.getRow(1).eachCell(cell => {
      cell.font = { bold: true };
      cell.border = {
        top: { style: 'thin' },
        left: { style: 'thin' },
        bottom: { style: 'thin' },
        right: { style: 'thin' },
      };
      cell.alignment = { vertical: 'middle', horizontal: 'center' };
    });

    let currentRow = 2;
    const groupNames = Object.keys(groupedStudents);
    for (let i = 0; i < groupNames.length; i++) {
      const groupName = groupNames[i];
      const members = groupedStudents[groupName];
      const startRow = currentRow;

      for (const member of members) {
        const row = worksheet.getRow(currentRow);
        row.getCell(1).value = sanitizeSpreadsheetCell(member.group);
        row.getCell(2).value = sanitizeSpreadsheetCell(member.fullName);
        row.getCell(3).value = sanitizeSpreadsheetCell(member.studentNumber);
        row.getCell(4).value = sanitizeSpreadsheetCell(member.registrationNumber);

        [2, 3, 4].forEach(colIndex => {
          const cell = row.getCell(colIndex);
          cell.border = {
            top: { style: 'thin' },
            left: { style: 'thin' },
            bottom: { style: 'thin' },
            right: { style: 'thin' },
          };
        });

        currentRow++;
      }

      const endRow = currentRow - 1;
      if (startRow < endRow) worksheet.mergeCells(startRow, 1, endRow, 1);

      const groupCell = worksheet.getCell(startRow, 1);
      groupCell.value = sanitizeSpreadsheetCell(groupName);
      groupCell.alignment = { vertical: 'middle', horizontal: 'center' };
      groupCell.border = {
        top: { style: 'thin' },
        left: { style: 'thin' },
        bottom: { style: 'thin' },
        right: { style: 'thin' },
      };
      groupCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF8EA9DB' } };

      if (i < groupNames.length - 1) currentRow++;
    }

    const buffer = await workbook.xlsx.writeBuffer();

    await db.auditLog.create({
      data: {
        userId: scope.userId,
        action: 'ROSTER_GROUPS_EXPORTED',
        details: JSON.stringify({ offeringId }),
      },
    });

    const unitCode = offering.unit.code.replace(/[^a-zA-Z0-9]/g, '_');
    const filename = `groups_roster_${unitCode}.xlsx`;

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
    logApiError('Group roster export failed', err, { request: req, module: 'Exports', action: 'EXPORT_GROUPS' });
    return NextResponse.json({ error: 'Unable to export group roster' }, { status: 500 });
  }
}
