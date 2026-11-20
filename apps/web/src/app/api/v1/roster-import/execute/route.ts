import { canManageOffering, loadCurrentScope, UnauthorizedError } from '@/lib/authorization';
import { logApiError } from '@/lib/api-logging';
import { rateLimit } from '@/lib/rateLimit';
import { NextResponse } from 'next/server';
import { db } from '@talora/database';
import { addGroupMember, createOrJoinImportedGroup, ImportedGroupConflict, transferGroupMember } from '@/lib/group-membership';
import { enrollmentRequiresApproval, getImportEnrollmentBlockReason } from '@/lib/enrollment-policy';
import { commitImportEnrollment, ImportEnrollmentConflict } from '@/lib/roster-import-enrollment';
import { duplicateImportRowIndexes, importEmailConflict, importIdentifiersConflict, IMPORT_EMAIL_CONFLICT, IMPORT_IDENTIFIER_CONFLICT, normalizeImportEmail, normalizeImportRegistrationNumber, normalizeImportStudentNumber } from '@/lib/roster-import-identifiers';
import type { UserScope } from '@talora/auth';
import ExcelJS from 'exceljs';
import crypto from 'crypto';
import { hashPassword } from '@talora/auth';
import { GoogleGenerativeAI } from '@google/generative-ai';

export const dynamic = 'force-dynamic';

const MAX_AI_IMPORT_ROWS = 250;
const MAX_AI_PAYLOAD_BYTES = 50_000;

class ImportGroupRuleError extends Error {}

type SimulatedGroup = { id: string; name: string; status: string; isLocked: boolean; leaderId: string; members: number; placeholders: number };

function generateTempPassword() {
  return crypto.randomBytes(8).toString('hex');
}

export async function POST(request: Request) {
  try {
    const scopeHeader = request.headers.get('x-user-scope');
    if (!scopeHeader) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const scope = await loadCurrentScope(scopeHeader) as UserScope;
    
    if (!scope.roles.some((r: any) => r.role === 'CLASS_REPRESENTATIVE' || r.role === 'PLATFORM_ADMIN')) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const formData = await request.formData();
    const file = formData.get('file') as File | null;
    const offeringId = formData.get('offeringId') as string;
    if (!offeringId || !(await canManageOffering(scope, offeringId))) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    const importType = formData.get('importType') as 'CLASS_ROSTER' | 'COURSE_ENROLLMENT';
    const mappingStr = formData.get('mapping') as string | null;
    const structureType = formData.get('structureType') as 'FLAT' | 'SECTION_BASED';
    const dryRun = formData.get('dryRun') === 'true';

    if (!file || !offeringId || !importType) {
      return NextResponse.json({ error: 'Missing required fields' }, { status: 400 });
    }
    if (file.size > 2 * 1024 * 1024) return NextResponse.json({ error: 'Maximum spreadsheet size is 2 MB' }, { status: 413 });

    if (!dryRun) {
      const rl = await rateLimit(`roster-import:${scope.userId}`, 5, 60 * 60 * 1000);
      if (!rl.success) {
        return NextResponse.json(
          { error: 'Too many import commits. Please try again later.' },
          {
            status: 429,
            headers: { 'Retry-After': String(Math.max(1, Math.ceil((rl.reset - Date.now()) / 1000))) },
          },
        );
      }
    }

    // Verify offering and get the cohort year
    const offering = await db.courseOffering.findUnique({
      where: { id: offeringId },
      include: { class: true, term: true }
    });

    if (!offering) {
      return NextResponse.json({ error: 'Offering not found' }, { status: 404 });
    }
    const institution = await db.institution.findUnique({ where: { id: offering.term.institutionId }, select: { enrollmentRequiresApproval: true } });
    if (!institution) return NextResponse.json({ error: 'Institution not found' }, { status: 404 });
    const approvalRequired = enrollmentRequiresApproval(institution.enrollmentRequiresApproval, offering.enrollmentRequiresApproval);

    // Attempt to extract year from cohort (e.g. "24/U" -> "24")
    // Fallback to the explicit year field on the ClassCohort model
    const cohortYearPrefix = offering.class.year.toString().slice(-2);

    const buffer = Buffer.from(await file.arrayBuffer());
    let extractedData: any[] = [];

    // --- PARSING PHASE ---
    if (structureType === 'FLAT') {
      if (!mappingStr) return NextResponse.json({ error: 'Missing column mapping' }, { status: 400 });
      const mapping = JSON.parse(mappingStr);
      
      const workbook = new ExcelJS.Workbook();
      if (file.name.endsWith('.csv')) {
        // eslint-disable-next-line @typescript-eslint/no-var-requires
        const { Readable } = require('stream');
        const stream = Readable.from(buffer);
        await workbook.csv.read(stream);
      } else {
        await workbook.xlsx.load(buffer as any);
      }
      
      const worksheet = workbook.worksheets[0];
      const allRows: any[][] = [];
      worksheet.eachRow({ includeEmpty: false }, (row) => {
        const values = Array.isArray(row.values) ? row.values.slice(1).map(v => v ? String(v).trim() : '') : [];
        if (values.some(v => v !== '')) allRows.push(values);
      });

      // Skip header row
      const dataRows = allRows.slice(1);
      if (dataRows.length > 2000) return NextResponse.json({ error: 'Maximum 2,000 rows per import' }, { status: 413 });
      
      extractedData = dataRows.map(row => {
        const getMapped = (field: string) => {
          const colIndex = Object.keys(mapping).find(key => mapping[key] === field);
          return colIndex !== undefined ? row[parseInt(colIndex)] : undefined;
        };
        
        return {
          fullName: getMapped('fullName'),
          studentNumber: getMapped('studentNumber'),
          email: getMapped('email'),
          registrationNumber: getMapped('registrationNumber'),
          groupName: getMapped('groupName'),
        };
      });

    } else {
      // SECTION_BASED AI Reparsing (bounded & explicit opt-in only)
      if (formData.get('allowExternalAI') !== 'true') return NextResponse.json({ error: 'External AI processing requires explicit permission' }, { status: 400 });

      const workbook = new ExcelJS.Workbook();
      if (file.name.endsWith('.csv')) {
        // eslint-disable-next-line @typescript-eslint/no-var-requires
        const { Readable } = require('stream');
        const stream = Readable.from(buffer);
        await workbook.csv.read(stream);
      } else {
        await workbook.xlsx.load(buffer as any);
      }
      const worksheet = workbook.worksheets[0];
      const allRows: any[][] = [];
      worksheet.eachRow({ includeEmpty: false }, (row) => {
        const values = Array.isArray(row.values) ? row.values.slice(1).map(v => v ? String(v).trim() : '') : [];
        if (values.some(v => v !== '')) allRows.push(values);
      });
      if (allRows.length > MAX_AI_IMPORT_ROWS) {
        return NextResponse.json(
          { error: 'Optional AI section parsing is limited to 250 rows. Reformat larger rosters as a standard flat table to import without external AI.' },
          { status: 413 },
        );
      }
      const serializedRows = JSON.stringify(allRows);
      if (Buffer.byteLength(serializedRows, 'utf8') > MAX_AI_PAYLOAD_BYTES) {
        return NextResponse.json(
          { error: 'Optional AI section parsing payload exceeds 50 KB. Reformat larger rosters as a standard flat table to import without external AI.' },
          { status: 413 },
        );
      }

      const apiKey = process.env.GEMINI_API_KEY;
      if (!apiKey) return NextResponse.json({ error: 'AI not configured' }, { status: 500 });

      const genAI = new GoogleGenerativeAI(apiKey);
      const model = genAI.getGenerativeModel({ model: "gemini-1.5-flash" });

      const prompt = `
        Analyze this university class list data extracted from a spreadsheet.
        It appears to be section-based (e.g. group names appearing as rows separating blocks of students).
        Extract ALL students and their assigned groups from this bounded dataset.
        Return ONLY a JSON object with this exact structure:
        {"extractedRows": [{"fullName": "...", "studentNumber": "...", "email": "...", "groupName": "..."}]}
        Data: ${serializedRows}
      `;

      try {
        const result = await model.generateContent(prompt);
        const text = result.response.text().replace(/```json/gi, '').replace(/```/gi, '').trim();
        const aiParsed = JSON.parse(text);
        extractedData = aiParsed.extractedRows;
      } catch {
        return NextResponse.json({ error: 'AI parsing failed on dataset' }, { status: 500 });
      }
    }

    if (!Array.isArray(extractedData) || extractedData.length > 2000) return NextResponse.json({ error: 'Could not read a valid import of at most 2,000 rows.' }, { status: 400 });
    const duplicateRows = duplicateImportRowIndexes(extractedData);

    // --- EXECUTION PHASE ---
    const results = {
      enrolled: 0,
      updated: 0,
      unchanged: 0,
      skipped: 0,
      errors: 0,
      retakers: 0,
      details: [] as any[]
    };

    // Track simulated changes across rows so the preview cannot promise the same place twice.
    const simulatedGroups = new Map<string, SimulatedGroup>();
    const simulatedAssignments = new Map<string, string>();
    for (let index = 0; index < extractedData.length; index++) {
      const data = extractedData[index];
      const rowNumber = structureType === 'FLAT' ? index + 2 : index + 1;
      if (!data || typeof data !== 'object' || Array.isArray(data) || typeof data.studentNumber !== 'string' || typeof data.fullName !== 'string' || !data.studentNumber.trim() || !data.fullName.trim()) {
        results.errors++;
        const row = data && typeof data === 'object' && !Array.isArray(data)
          ? { fullName: typeof data.fullName === 'string' ? data.fullName : '', studentNumber: typeof data.studentNumber === 'string' ? data.studentNumber : '' }
          : {};
        results.details.push({ rowNumber, row, error: 'Missing required fields (Name or Student Number)' });
        continue;
      }
      if (duplicateRows.has(index)) {
        results.errors++;
        results.details.push({ rowNumber, row: data, error: 'Duplicate student number, registration number, or email in this file. Correct each duplicate row before importing.' });
        continue;
      }

      let isNewEnrollment = false;
      let isGroupUpdated = false;

      const studentNumber = normalizeImportStudentNumber(data.studentNumber);
      const email = typeof data.email === 'string' ? normalizeImportEmail(data.email) || null : null;
      const registrationNumber = typeof data.registrationNumber === 'string' ? normalizeImportRegistrationNumber(data.registrationNumber) || null : null;
      if (!studentNumber) {
        results.errors++;
        results.details.push({ rowNumber, row: data, error: 'Missing required fields (Name or Student Number)' });
        continue;
      }
      
      // 1. Check Retaker Status
      // E.g. "23/U/1234" vs cohort year "24"
      const match = studentNumber.match(/^(\d{2})/);
      const rowYearPrefix = match ? match[1] : null;
      const isRetaker = rowYearPrefix && rowYearPrefix !== cohortYearPrefix;

      if (isRetaker) {
        results.retakers++;
        if (importType === 'CLASS_ROSTER') {
          results.errors++;
          results.details.push({ rowNumber, row: data, error: 'Retaker found in a Class Roster import. Use Course Enrollment mode instead.' });
          continue;
        }
      }

      try {
        // 2. Find or Create User
        let user: { id: string; registrationNumber: string | null; email: string } | null = await db.user.findFirst({ where: { studentNumber, institutionId: offering.term.institutionId }, select: { id: true, registrationNumber: true, email: true } });
        const registrationOwner = registrationNumber ? await db.user.findFirst({ where: { registrationNumber, institutionId: offering.term.institutionId }, select: { id: true } }) : null;
        if (importIdentifiersConflict(user, registrationOwner, registrationNumber)) {
          results.errors++;
          results.details.push({ rowNumber, row: data, error: IMPORT_IDENTIFIER_CONFLICT });
          continue;
        }
        const otherEmailOwner = email ? await db.user.findFirst({ where: { email: { equals: email, mode: 'insensitive' }, ...(user ? { id: { not: user.id } } : {}) }, select: { id: true } }) : null;
        if (importEmailConflict(user, otherEmailOwner, email)) {
          results.errors++;
          results.details.push({ rowNumber, row: data, error: IMPORT_EMAIL_CONFLICT });
          continue;
        }
        const enrollmentExists = user ? await db.enrollment.findUnique({
          where: { studentId_offeringId: { studentId: user.id, offeringId: offering.id } },
          select: { id: true, status: true, requiresReapplicationApproval: true },
        }) : null;
        const enrollmentBlockReason = getImportEnrollmentBlockReason(enrollmentExists, approvalRequired);
        if (enrollmentBlockReason) {
          results.errors++;
          results.details.push({ rowNumber, row: data, error: enrollmentBlockReason });
          continue;
        }
        if (!user && !email) {
          results.skipped++;
          results.details.push({ rowNumber, row: data, warning: 'No email provided. Account cannot be created.' });
          continue;
        }
        if (dryRun) {
          if (!user) user = { id: `temp-user-${studentNumber}`, registrationNumber, email: email! };
          isNewEnrollment = !enrollmentExists;
        } else {
          // Hash outside the transaction; the helper re-reads the user and policy before any write.
          const passwordHash = !user ? await hashPassword(generateTempPassword()) : undefined;
          const committed = await commitImportEnrollment({
            offeringId: offering.id, institutionId: offering.term.institutionId, classId: offering.classId,
            studentNumber, fullName: data.fullName, email, registrationNumber: registrationNumber ?? undefined,
            passwordHash, addClassRole: importType === 'CLASS_ROSTER' && !isRetaker, actorId: scope.userId,
          });
          user = { id: committed.userId, registrationNumber, email: email ?? user?.email ?? '' };
          isNewEnrollment = committed.created;
        }

        // 5. Handle Group Assignment
        const name = typeof data.groupName === 'string' ? data.groupName.trim() : '';
        if (name) {
          const savedMembership = await db.groupMembership.findUnique({
            where: { studentId_activeOfferingId: { studentId: user!.id, activeOfferingId: offering.id } },
          });
          const currentGroupId = dryRun ? simulatedAssignments.get(user!.id) ?? savedMembership?.groupId : savedMembership?.groupId;
          let simulated = dryRun ? simulatedGroups.get(name) : undefined;
          const group = simulated ? null : await db.group.findFirst({
            where: { offeringId: offering.id, name },
            orderBy: { status: 'asc' },
            include: { _count: { select: { memberships: { where: { archivedAt: null } }, placeholders: true } } },
          });
          if (dryRun && !simulated && group) {
            simulated = { id: group.id, name, status: group.status, isLocked: group.isLocked, leaderId: group.leaderId, members: group._count.memberships, placeholders: group._count.placeholders };
            simulatedGroups.set(name, simulated);
          }
          if (!group && !simulated) {
            if (currentGroupId) throw new ImportGroupRuleError('Create the target group before moving an existing member.');
            if (offering.maxGroupSize < 1) throw new ImportGroupRuleError('The target group has no available places.');
            if (dryRun) {
              simulated = { id: `temp-group-${name}`, name, status: 'FORMING', isLocked: false, leaderId: user!.id, members: 1, placeholders: 0 };
              simulatedGroups.set(name, simulated);
              simulatedAssignments.set(user!.id, simulated.id);
            } else {
              const outcome = await createOrJoinImportedGroup(offering.id, user!.id, name);
              isGroupUpdated = outcome.joined;
            }
            if (dryRun) isGroupUpdated = true;
          } else {
            const targetId = simulated?.id ?? group!.id;
            if ((simulated?.status ?? group!.status) === 'ARCHIVED' || (simulated?.isLocked ?? group!.isLocked)) throw new ImportGroupRuleError('The target group is unavailable.');
            if (currentGroupId !== targetId) {
              if (dryRun) {
                if (!simulated || simulated.status === 'ARCHIVED' || simulated.isLocked) throw new ImportGroupRuleError('The target group is unavailable.');
                if (simulated.members + simulated.placeholders >= offering.maxGroupSize) throw new ImportGroupRuleError('The target group is full.');
                if (currentGroupId) {
                  let source = Array.from(simulatedGroups.values()).find(item => item.id === currentGroupId);
                  if (!source) {
                    const stored = await db.group.findUnique({ where: { id: currentGroupId }, include: { _count: { select: { memberships: { where: { archivedAt: null } }, placeholders: true } } } });
                    if (!stored || stored.offeringId !== offering.id) throw new ImportGroupRuleError('The current group is unavailable.');
                    source = { id: stored.id, name: stored.name, status: stored.status, isLocked: stored.isLocked, leaderId: stored.leaderId, members: stored._count.memberships, placeholders: stored._count.placeholders };
                    simulatedGroups.set(stored.name, source);
                  }
                  if (source.status === 'ARCHIVED' || source.isLocked) throw new ImportGroupRuleError('The current group is unavailable.');
                  if (source.leaderId === user!.id && source.members > 1) throw new ImportGroupRuleError('Transfer leadership before moving this student.');
                  source.members--;
                  if (source.members === 0) source.status = 'ARCHIVED';
                }
                if (simulated.members === 0) simulated.leaderId = user!.id;
                simulated.members++;
                simulatedAssignments.set(user!.id, targetId);
              } else if (currentGroupId) {
                await transferGroupMember(currentGroupId, targetId, user!.id, offering.id, scope.userId);
              } else {
                await addGroupMember(targetId, user!.id);
              }
              isGroupUpdated = true;
              if (currentGroupId) results.details.push({ rowNumber, row: data, warning: `Moved from previous group to '${name}'.` });
            }
          }
        }

        if (isNewEnrollment) {
          results.enrolled++;
        } else if (isGroupUpdated) {
          results.updated++;
        } else {
          results.unchanged++;
        }

      } catch (err: unknown) {
        if (err instanceof UnauthorizedError) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
        logApiError('Error importing row', err instanceof Error ? err.name : 'IMPORT_ROW_ERROR', {
          request,
          userId: scope.userId,
          module: 'RosterImport',
          action: 'IMPORT_ROW',
          rowNumber,
        });
        const baseError = err instanceof ImportGroupRuleError || err instanceof ImportEnrollmentConflict || err instanceof ImportedGroupConflict
          ? err.message
          : 'Could not process this row. Check the supplied details before trying again.';
        if (!dryRun && isNewEnrollment) results.enrolled++;
        results.errors++;
        results.details.push({
          rowNumber,
          row: data,
          error: !dryRun && isNewEnrollment ? `Enrollment saved, but group assignment failed: ${baseError}` : baseError,
        });
      }
    }

    if (!dryRun) {
      await db.auditLog.create({
        data: {
          userId: scope.userId,
          action: 'ROSTER_IMPORT_COMMITTED',
          details: JSON.stringify({
            offeringId: offering.id,
            importType,
            structureType,
            totalRows: extractedData.length,
            enrolled: results.enrolled,
            updated: results.updated,
            unchanged: results.unchanged,
            errors: results.errors,
          }),
        },
      });
    }

    return NextResponse.json({ data: results });

  } catch (error) {
    if (error instanceof UnauthorizedError) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    logApiError('Error executing import', error instanceof Error ? error.name : 'IMPORT_EXECUTE_ERROR', {
      request,
      module: 'RosterImport',
      action: 'EXECUTE',
    });
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
