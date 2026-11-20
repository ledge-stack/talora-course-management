import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { db } from '@talora/database';
import { commitImportEnrollment, ImportEnrollmentConflict } from '../lib/roster-import-enrollment';
import { createGroupWithNextNumber, createOrJoinImportedGroup, ImportedGroupConflict } from '../lib/group-membership';
import { POST as executeImport } from '../app/api/v1/roster-import/execute/route';

const auth = vi.hoisted(() => ({ actorId: '' }));
vi.mock('../lib/authorization', () => ({ loadCurrentScope: vi.fn(async () => ({ userId: auth.actorId, roles: [{ role: 'CLASS_REPRESENTATIVE' }] })), canManageOffering: vi.fn(async () => true), UnauthorizedError: class extends Error {} }));

const enabled = process.env.TALORA_IMPORT_DB_TEST === '1';
if (enabled) {
  const url = new URL(process.env.DATABASE_URL || '');
  if (!['localhost', '127.0.0.1'].includes(url.hostname) || url.pathname !== '/talora_import_test') {
    throw new Error('Import database tests require the dedicated local talora_import_test database.');
  }
}

describe.skipIf(!enabled)('roster import against disposable PostgreSQL', () => {
  const id = randomUUID();
  let institutionId = ''; let termId = ''; let classId = ''; let unitId = ''; let offeringId = ''; let actorId = '';
  const studentNumber = `synthetic-${id}`;
  const input = () => ({ offeringId, institutionId, classId, studentNumber, fullName: 'Synthetic Student', email: `student-${id}@example.test`, registrationNumber: `REG-${id.toUpperCase()}`, passwordHash: 'synthetic-hash', addClassRole: true, actorId });
  beforeAll(async () => {
    const institution = await db.institution.create({ data: { name: 'Synthetic institution', code: `test-${id}` } }); institutionId = institution.id;
    const term = await db.academicTerm.create({ data: { institutionId, name: 'Synthetic term', startDate: new Date('2026-01-01'), endDate: new Date('2026-12-31') } }); termId = term.id;
    const cohort = await db.classCohort.create({ data: { name: 'Synthetic class', year: 2026, institutionId } }); classId = cohort.id;
    const unit = await db.courseUnit.create({ data: { institutionId, code: `unit-${id}`, title: 'Synthetic course' } }); unitId = unit.id;
    const offering = await db.courseOffering.create({ data: { unitId, termId, classId } }); offeringId = offering.id;
    const actor = await db.user.create({ data: { institutionId, email: `actor-${id}@example.test`, fullName: 'Synthetic representative', passwordHash: 'synthetic-hash' } }); actorId = actor.id; auth.actorId = actor.id;
  }, 30000);
  afterAll(async () => {
    await db.rateLimitBucket.deleteMany();
    if (actorId) await db.auditLog.deleteMany({ where: { userId: actorId } });
    if (offeringId) {
      await db.enrollment.deleteMany({ where: { offeringId } });
      await db.userRole.deleteMany({ where: { classId } });
      await db.courseOffering.deleteMany({ where: { id: offeringId } });
    }
    if (institutionId) await db.user.deleteMany({ where: { institutionId } });
    if (unitId) await db.courseUnit.deleteMany({ where: { id: unitId } });
    if (classId) await db.classCohort.deleteMany({ where: { id: classId } });
    if (termId) await db.academicTerm.deleteMany({ where: { id: termId } });
    if (institutionId) await db.institution.deleteMany({ where: { id: institutionId } });
    await db.$disconnect();
  }, 30000);
  it('rolls back account and enrollment if the event write fails', async () => {
    await expect(commitImportEnrollment({ ...input(), actorId: randomUUID() })).rejects.toThrow();
    expect(await db.user.findFirst({ where: { institutionId, studentNumber } })).toBeNull();
    expect(await db.enrollment.count({ where: { offeringId } })).toBe(0);
    expect(await db.userRole.count({ where: { classId } })).toBe(0);
  });
  it('rechecks a changed approval policy before writing', async () => {
    await db.institution.update({ where: { id: institutionId }, data: { enrollmentRequiresApproval: true } });
    try {
      await expect(commitImportEnrollment(input())).rejects.toBeInstanceOf(ImportEnrollmentConflict);
      expect(await db.user.findFirst({ where: { institutionId, studentNumber } })).toBeNull();
    } finally { await db.institution.update({ where: { id: institutionId }, data: { enrollmentRequiresApproval: false } }); }
  });
  it('retries concurrent enrollment without duplicate enrollment, role or event', async () => {
    const user = await db.user.create({ data: { institutionId, email: input().email, fullName: 'Synthetic Student', studentNumber, registrationNumber: input().registrationNumber, passwordHash: 'synthetic-hash' } });
    const outcomes = await Promise.all([commitImportEnrollment(input()), commitImportEnrollment(input())]);
    expect(outcomes.map(result => result.created).sort()).toEqual([false, true]);
    expect(await db.enrollment.count({ where: { offeringId, studentId: user.id } })).toBe(1);
    expect(await db.userRole.count({ where: { userId: user.id, classId, role: 'STUDENT' } })).toBe(1);
    expect(await db.enrollmentEvent.count({ where: { enrollment: { offeringId, studentId: user.id }, action: 'ENROLLMENT_IMPORTED' } })).toBe(1);
  }, 30000);
  it('rolls back a named group and its sequence if first-member creation fails', async () => {
    const leader = await db.user.create({ data: { institutionId, email: `leader-${id}@example.test`, fullName: 'Synthetic Leader', studentNumber: `leader-${id}`, passwordHash: 'synthetic-hash' } });
    await db.enrollment.create({ data: { offeringId, studentId: leader.id, status: 'ACTIVE' } });
    const group = await createGroupWithNextNumber(offeringId, leader.id, { addLeaderAsMember: true, displayName: 'Synthetic group' });
    expect(group.name).toBe('Synthetic group');
    expect(await db.groupMembership.count({ where: { groupId: group.id, studentId: leader.id } })).toBe(1);
    const before = await db.courseOffering.findUniqueOrThrow({ where: { id: offeringId }, select: { nextGroupSequence: true } });
    await expect(createGroupWithNextNumber(offeringId, leader.id, { addLeaderAsMember: true, displayName: 'Duplicate' })).rejects.toThrow();
    const after = await db.courseOffering.findUniqueOrThrow({ where: { id: offeringId }, select: { nextGroupSequence: true } });
    expect(after.nextGroupSequence).toBe(before.nextGroupSequence);
    expect(await db.group.count({ where: { offeringId, name: 'Duplicate' } })).toBe(0);
  }, 30000);
  it('serializes concurrent imports to one named group and makes retries idempotent', async () => {
    const first = await db.user.create({ data: { institutionId, email: `first-${id}@example.test`, fullName: 'Synthetic First', studentNumber: `first-${id}`, passwordHash: 'synthetic-hash' } });
    const second = await db.user.create({ data: { institutionId, email: `second-${id}@example.test`, fullName: 'Synthetic Second', studentNumber: `second-${id}`, passwordHash: 'synthetic-hash' } });
    await db.enrollment.createMany({ data: [{ offeringId, studentId: first.id, status: 'ACTIVE' }, { offeringId, studentId: second.id, status: 'ACTIVE' }] });
    const before = await db.courseOffering.findUniqueOrThrow({ where: { id: offeringId }, select: { nextGroupSequence: true } });
    const name = `Concurrent ${id}`;
    const outcomes = await Promise.all([createOrJoinImportedGroup(offeringId, first.id, name), createOrJoinImportedGroup(offeringId, second.id, name)]);
    expect(outcomes.every(result => result.joined)).toBe(true);
    const groups = await db.group.findMany({ where: { offeringId, name }, include: { _count: { select: { memberships: true } } } });
    expect(groups).toHaveLength(1); expect(groups[0]._count.memberships).toBe(2);
    expect(await createOrJoinImportedGroup(offeringId, first.id, name)).toEqual({ joined: false });
    const after = await db.courseOffering.findUniqueOrThrow({ where: { id: offeringId }, select: { nextGroupSequence: true } });
    expect(after.nextGroupSequence).toBe(before.nextGroupSequence + 1);
  }, 30000);
  it('assigns leadership and its role when joining an empty representative-created group', async () => {
    const student = await db.user.create({ data: { institutionId, email: `empty-${id}@example.test`, fullName: 'Synthetic Student', studentNumber: `empty-${id}`, passwordHash: 'synthetic-hash' } });
    await db.enrollment.create({ data: { offeringId, studentId: student.id, status: 'ACTIVE' } });
    const group = await createGroupWithNextNumber(offeringId, actorId, { displayName: `Empty ${id}` });
    expect(await createOrJoinImportedGroup(offeringId, student.id, group.name)).toEqual({ joined: true });
    const updated = await db.group.findUniqueOrThrow({ where: { id: group.id } });
    expect(updated.leaderId).toBe(student.id);
    expect(await db.userRole.count({ where: { userId: student.id, classId, role: 'GROUP_LEADER' } })).toBe(1);
  }, 30000);
  it('does not add a member to a full or locked imported group', async () => {
    const first = await db.user.create({ data: { institutionId, email: `full-first-${id}@example.test`, fullName: 'Synthetic First', studentNumber: `full-first-${id}`, passwordHash: 'synthetic-hash' } });
    const second = await db.user.create({ data: { institutionId, email: `full-second-${id}@example.test`, fullName: 'Synthetic Second', studentNumber: `full-second-${id}`, passwordHash: 'synthetic-hash' } });
    await db.enrollment.createMany({ data: [{ offeringId, studentId: first.id, status: 'ACTIVE' }, { offeringId, studentId: second.id, status: 'ACTIVE' }] });
    const name = `Full ${id}`;
    await db.courseOffering.update({ where: { id: offeringId }, data: { maxGroupSize: 1 } });
    try {
      await createOrJoinImportedGroup(offeringId, first.id, name);
      await expect(createOrJoinImportedGroup(offeringId, second.id, name)).rejects.toBeInstanceOf(ImportedGroupConflict);
      const group = await db.group.findFirstOrThrow({ where: { offeringId, name } });
      await db.group.update({ where: { id: group.id }, data: { isLocked: true } });
      await expect(createOrJoinImportedGroup(offeringId, second.id, name)).rejects.toBeInstanceOf(ImportedGroupConflict);
      expect(await db.groupMembership.count({ where: { groupId: group.id } })).toBe(1);
    } finally { await db.courseOffering.update({ where: { id: offeringId }, data: { maxGroupSize: 10 } }); }
  }, 30000);
  it('rejects identifiers belonging to different accounts without changing either', async () => {
    const first = await db.user.create({ data: { institutionId, email: `conflict-a-${id}@example.test`, fullName: 'Synthetic First', studentNumber: `conflict-a-${id}`, registrationNumber: `REG-A-${id.toUpperCase()}`, passwordHash: 'synthetic-hash' } });
    await db.user.create({ data: { institutionId, email: `conflict-b-${id}@example.test`, fullName: 'Synthetic Second', studentNumber: `conflict-b-${id}`, registrationNumber: `REG-B-${id.toUpperCase()}`, passwordHash: 'synthetic-hash' } });
    await expect(commitImportEnrollment({ ...input(), studentNumber: `conflict-a-${id}`, registrationNumber: `REG-B-${id.toUpperCase()}` })).rejects.toThrow('The student and registration numbers need administrator review.');
    expect(await db.enrollment.count({ where: { offeringId, studentId: first.id } })).toBe(0);
    expect(await db.userRole.count({ where: { classId, userId: first.id } })).toBe(0);
  }, 30000);
  it('does not treat an identifier in another institution as a conflict', async () => {
    const other = await db.institution.create({ data: { name: 'Synthetic other institution', code: `other-${id}` } });
    const registrationNumber = `CROSS-${id.toUpperCase()}`;
    try {
      await db.user.create({ data: { institutionId: other.id, email: `foreign-${id}@example.test`, fullName: 'Synthetic Foreign', studentNumber: `foreign-${id}`, registrationNumber, passwordHash: 'synthetic-hash' } });
      const result = await commitImportEnrollment({ ...input(), studentNumber: `local-${id}`, email: `local-${id}@example.test`, registrationNumber });
      expect(result.created).toBe(true);
      expect(await db.user.count({ where: { institutionId, registrationNumber } })).toBe(1);
    } finally {
      await db.user.deleteMany({ where: { institutionId: other.id } });
      await db.institution.delete({ where: { id: other.id } });
    }
  }, 30000);
  it('rejects a globally claimed email regardless of case without creating a local account', async () => {
    const other = await db.institution.create({ data: { name: 'Synthetic email institution', code: `email-other-${id}` } });
    const email = `Shared-${id}@example.test`;
    const localNumber = `email-local-${id}`;
    try {
      await db.user.create({ data: { institutionId: other.id, email, fullName: 'Synthetic Foreign', studentNumber: `email-foreign-${id}`, passwordHash: 'synthetic-hash' } });
      await expect(commitImportEnrollment({ ...input(), studentNumber: localNumber, registrationNumber: `EMAIL-${id.toUpperCase()}`, email: `  ${email.toLowerCase()}  ` })).rejects.toThrow('The email address needs administrator review.');
      expect(await db.user.count({ where: { institutionId, studentNumber: localNumber } })).toBe(0);
    } finally {
      await db.user.deleteMany({ where: { institutionId: other.id } });
      await db.institution.delete({ where: { id: other.id } });
    }
  }, 30000);
  it('matches email case without changing an existing verified address', async () => {
    const email = `Mixed-${id}@example.test`;
    const student = await db.user.create({ data: { institutionId, email, fullName: 'Synthetic Existing', studentNumber: `mixed-${id}`, passwordHash: 'synthetic-hash', isEmailVerified: true } });
    const result = await commitImportEnrollment({ ...input(), studentNumber: `mixed-${id}`, registrationNumber: undefined, email: ` ${email.toLowerCase()} ` });
    expect(result.userId).toBe(student.id);
    const after = await db.user.findUniqueOrThrow({ where: { id: student.id }, select: { email: true, isEmailVerified: true } });
    expect(after).toEqual({ email, isEmailVerified: true });
  }, 30000);
  it('does not write duplicate email rows and still processes an unrelated row', async () => {
    const number = `26email-valid-${id}`;
    const valid = await db.user.create({ data: { institutionId, email: `unique-${id}@example.test`, fullName: 'Synthetic Valid', studentNumber: number, passwordHash: 'synthetic-hash' } });
    const csv = `Name,Number,Email\nOne,26email-a-${id},Shared-${id}@example.test\nTwo,26email-b-${id}, shared-${id}@example.test \nValid,${number},unique-${id}@example.test\n`;
    const form = new FormData(); form.append('file', new File([csv], 'sample.csv', { type: 'text/csv' }));
    form.append('offeringId', offeringId); form.append('importType', 'COURSE_ENROLLMENT'); form.append('structureType', 'FLAT'); form.append('dryRun', 'false');
    form.append('mapping', JSON.stringify({ 0: 'fullName', 1: 'studentNumber', 2: 'email' }));
    await db.rateLimitBucket.deleteMany();
    const response = await executeImport(new Request('http://localhost', { method: 'POST', headers: { 'x-user-scope': 'synthetic' }, body: form }));
    const body = await response.json();
    expect(body.data.errors).toBe(2); expect(body.data.enrolled).toBe(1);
    expect(await db.enrollment.count({ where: { offeringId, studentId: valid.id } })).toBe(1);
    expect(await db.user.count({ where: { institutionId, email: { equals: `shared-${id}@example.test`, mode: 'insensitive' } } })).toBe(0);
  }, 30000);
  it('previews and commits only unrelated rows when a file repeats a student number', async () => {
    const validNumber = `26valid${id}`;
    const duplicateNumber = `26dup${id}`;
    const registrationNumber = `VALID${id.toUpperCase()}`;
    const valid = await db.user.create({ data: { institutionId, email: `valid-${id}@example.test`, fullName: 'Synthetic Valid', studentNumber: validNumber, registrationNumber, passwordHash: 'synthetic-hash' } });
    const importRequest = (dryRun: boolean) => {
      const csv = `Name,Number,Registration\nOne,${duplicateNumber},DUPA${id}\nTwo,26 dup${id},DUPB${id}\nValid,${validNumber},${registrationNumber}\n`;
      const form = new FormData();
      form.append('file', new File([csv], 'sample.csv', { type: 'text/csv' }));
      form.append('offeringId', offeringId); form.append('importType', 'COURSE_ENROLLMENT'); form.append('structureType', 'FLAT'); form.append('dryRun', String(dryRun));
      form.append('mapping', JSON.stringify({ 0: 'fullName', 1: 'studentNumber', 2: 'registrationNumber' }));
      return new Request('http://localhost', { method: 'POST', headers: { 'x-user-scope': 'synthetic' }, body: form });
    };
    const preview = await (await executeImport(importRequest(true))).json();
    expect(preview.data.errors).toBe(2); expect(preview.data.enrolled).toBe(1);
    expect(await db.enrollment.count({ where: { offeringId, studentId: valid.id } })).toBe(0);
    await db.rateLimitBucket.deleteMany();
    const committed = await (await executeImport(importRequest(false))).json();
    expect(committed.data.errors).toBe(2); expect(committed.data.enrolled).toBe(1);
    expect(await db.enrollment.count({ where: { offeringId, studentId: valid.id } })).toBe(1);
    expect(await db.user.count({ where: { institutionId, studentNumber: duplicateNumber } })).toBe(0);
  }, 30000);
});

describe.skipIf(!process.env.TALORA_IMPORT_DB_TEST)('archived group membership lifecycle (postgres)', () => {
  it('retains archived memberships, enforces one active group per student per offering, frees members after archive, and isolates submissions', async () => {
    const suffix = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    const inst = await db.institution.create({
      data: { name: `Synthetic Lifecycle Inst ${suffix}`, code: `SYN-LIFE-${suffix}`.toUpperCase() },
    });
    const term = await db.academicTerm.create({
      data: {
        institutionId: inst.id,
        name: `Term ${suffix}`,
        startDate: new Date('2026-01-01T00:00:00Z'),
        endDate: new Date('2026-06-01T00:00:00Z'),
      },
    });
    const cls = await db.classCohort.create({
      data: { institutionId: inst.id, name: `Class ${suffix}`, year: 2026 },
    });
    const unit = await db.courseUnit.create({
      data: { institutionId: inst.id, code: `CSC-${suffix}`.toUpperCase(), title: 'Synthetic Systems' },
    });
    const off = await db.courseOffering.create({
      data: { unitId: unit.id, termId: term.id, classId: cls.id, minGroupSize: 1, maxGroupSize: 4 },
    });

    try {
      const [repStudent, student2, student3] = await Promise.all([
        db.user.create({
          data: {
            institutionId: inst.id,
            email: `rep-${suffix}@synthetic.example.test`,
            passwordHash: 'synthetic-hash',
            fullName: 'Rep Student',
            studentNumber: `26REP${suffix}`,
            registrationNumber: `26/U/REP/${suffix.toUpperCase()}`,
          },
        }),
        db.user.create({
          data: {
            institutionId: inst.id,
            email: `s2-${suffix}@synthetic.example.test`,
            passwordHash: 'synthetic-hash',
            fullName: 'Student Two',
            studentNumber: `26S2${suffix}`,
            registrationNumber: `26/U/S2/${suffix.toUpperCase()}`,
          },
        }),
        db.user.create({
          data: {
            institutionId: inst.id,
            email: `s3-${suffix}@synthetic.example.test`,
            passwordHash: 'synthetic-hash',
            fullName: 'Student Three',
            studentNumber: `26S3${suffix}`,
            registrationNumber: `26/U/S3/${suffix.toUpperCase()}`,
          },
        }),
      ]);

      await db.userRole.createMany({
        data: [
          { userId: repStudent.id, role: 'STUDENT', classId: cls.id },
          { userId: repStudent.id, role: 'CLASS_REPRESENTATIVE', classId: cls.id },
          { userId: repStudent.id, role: 'GROUP_LEADER', classId: cls.id },
          { userId: student2.id, role: 'STUDENT', classId: cls.id },
          { userId: student3.id, role: 'STUDENT', classId: cls.id },
        ],
      });
      await db.enrollment.createMany({
        data: [
          { studentId: repStudent.id, offeringId: off.id, status: 'ACTIVE' },
          { studentId: student2.id, offeringId: off.id, status: 'ACTIVE' },
          { studentId: student3.id, offeringId: off.id, status: 'ACTIVE' },
        ],
      });

      const group1 = await db.group.create({
        data: {
          offeringId: off.id,
          sequenceNumber: 1,
          name: 'Group 1',
          leaderId: repStudent.id,
          status: 'FORMING',
          isOpen: true,
        },
      });
      const groupOther = await db.group.create({
        data: {
          offeringId: off.id,
          sequenceNumber: 2,
          name: 'Group 2',
          leaderId: student3.id,
          status: 'FORMING',
          isOpen: true,
        },
      });
      await db.courseOffering.update({ where: { id: off.id }, data: { nextGroupSequence: 3 } });

      await db.groupMembership.createMany({
        data: [
          { groupId: group1.id, studentId: repStudent.id, offeringId: off.id, activeOfferingId: off.id },
          { groupId: group1.id, studentId: student2.id, offeringId: off.id, activeOfferingId: off.id },
          { groupId: groupOther.id, studentId: student3.id, offeringId: off.id, activeOfferingId: off.id },
        ],
      });

      // Duplicate active membership in the same offering must be rejected by DB unique index.
      await expect(db.groupMembership.create({
        data: { groupId: groupOther.id, studentId: student2.id, offeringId: off.id, activeOfferingId: off.id },
      })).rejects.toMatchObject({ code: 'P2002' });

      const assignment = await db.assignment.create({
        data: {
          offeringId: off.id,
          title: 'Synthetic Assignment 1',
          description: 'Lifecycle test',
          dueDate: new Date(Date.now() + 86_400_000),
          type: 'HOMEWORK',
        },
      });
      await db.submission.create({
        data: {
          assignmentId: assignment.id,
          groupId: group1.id,
          studentId: student2.id,
          fileUrl: 'https://files.example.edu/group1-v1.pdf',
        },
      });

      await db.groupChangeRequest.create({
        data: {
          studentId: student3.id,
          groupId: groupOther.id,
          targetGroupId: group1.id,
          reason: 'Transfer to Group 1',
          status: 'PENDING',
        },
      });

      // Execute archive transition matching DELETE /api/v1/groups/[id].
      const now = new Date();
      await db.$transaction(async tx => {
        await tx.group.update({
          where: { id: group1.id },
          data: { status: 'ARCHIVED', isOpen: false, isLocked: true },
        });
        await tx.groupMembership.updateMany({
          where: { groupId: group1.id, archivedAt: null },
          data: { activeOfferingId: null, archivedAt: now },
        });
        await tx.groupChangeRequest.updateMany({
          where: { OR: [{ groupId: group1.id }, { targetGroupId: group1.id }], status: 'PENDING' },
          data: { status: 'GROUP_ARCHIVED' },
        });
        const remainingLed = await tx.group.count({
          where: { leaderId: repStudent.id, status: { not: 'ARCHIVED' }, offering: { classId: cls.id } },
        });
        if (remainingLed === 0) {
          await tx.userRole.deleteMany({
            where: { userId: repStudent.id, role: 'GROUP_LEADER', classId: cls.id },
          });
        }
      });

      const retained = await db.groupMembership.findMany({
        where: { groupId: group1.id },
      });
      expect(retained).toHaveLength(2);
      expect(retained.every(m => m.activeOfferingId === null && m.archivedAt !== null)).toBe(true);
      expect(await db.groupChangeRequest.count({ where: { targetGroupId: group1.id, status: 'GROUP_ARCHIVED' } })).toBe(1);
      expect(await db.userRole.count({ where: { userId: repStudent.id, role: 'GROUP_LEADER', classId: cls.id } })).toBe(0);

      // Freed students (including rep-student) can join or create a new active group without reusing number 1.
      const group3 = await db.group.create({
        data: {
          offeringId: off.id,
          sequenceNumber: 3,
          name: 'Group 3',
          leaderId: repStudent.id,
          status: 'FORMING',
          isOpen: true,
        },
      });
      await db.groupMembership.createMany({
        data: [
          { groupId: group3.id, studentId: repStudent.id, offeringId: off.id, activeOfferingId: off.id },
          { groupId: group3.id, studentId: student2.id, offeringId: off.id, activeOfferingId: off.id },
        ],
      });

      // Duplicate active membership must still be blocked while in the new active group.
      await expect(db.groupMembership.create({
        data: { groupId: groupOther.id, studentId: repStudent.id, offeringId: off.id, activeOfferingId: off.id },
      })).rejects.toMatchObject({ code: 'P2002' });

      // Submitting in the new active group creates its own Submission and leaves archived Group 1's work untouched.
      await db.submission.create({
        data: {
          assignmentId: assignment.id,
          groupId: group3.id,
          studentId: student2.id,
          fileUrl: 'https://files.example.edu/group3-v1.pdf',
        },
      });
      const allSubmissions = await db.submission.findMany({
        where: { assignmentId: assignment.id },
        orderBy: { groupId: 'asc' },
      });
      expect(allSubmissions).toHaveLength(2);
      expect(allSubmissions.find(s => s.groupId === group1.id)?.fileUrl).toBe('https://files.example.edu/group1-v1.pdf');
      expect(allSubmissions.find(s => s.groupId === group3.id)?.fileUrl).toBe('https://files.example.edu/group3-v1.pdf');

      // Also verify legacy backfill sets NULL activeOfferingId and non-null archivedAt for already-archived groups.
      await db.$transaction(async tx => {
        await tx.$executeRawUnsafe('CREATE TEMP TABLE "Group" (id TEXT PRIMARY KEY, status TEXT, "updatedAt" TIMESTAMP(3)) ON COMMIT DROP');
        await tx.$executeRawUnsafe('CREATE TEMP TABLE "GroupMembership" (id TEXT PRIMARY KEY, "groupId" TEXT, "studentId" TEXT, "offeringId" TEXT, "joinedAt" TIMESTAMP(3)) ON COMMIT DROP');
        await tx.$executeRawUnsafe('INSERT INTO "Group" VALUES (\'g-arch\', \'ARCHIVED\', \'2026-02-01\'), (\'g-live\', \'FORMING\', \'2026-02-02\')');
        await tx.$executeRawUnsafe('INSERT INTO "GroupMembership" VALUES (\'m-arch\', \'g-arch\', \'s1\', \'off1\', \'2026-01-15\'), (\'m-live\', \'g-live\', \'s1\', \'off1\', \'2026-02-02\')');
        await tx.$executeRawUnsafe('CREATE UNIQUE INDEX "GroupMembership_studentId_offeringId_key" ON "GroupMembership"("studentId", "offeringId") WHERE false');
        await tx.$executeRawUnsafe('ALTER TABLE "GroupMembership" ADD COLUMN "activeOfferingId" TEXT');
        await tx.$executeRawUnsafe('ALTER TABLE "GroupMembership" ADD COLUMN "archivedAt" TIMESTAMP(3)');
        await tx.$executeRawUnsafe('UPDATE "GroupMembership" m SET "activeOfferingId" = m."offeringId" FROM "Group" g WHERE g."id" = m."groupId" AND g."status" <> \'ARCHIVED\'');
        await tx.$executeRawUnsafe('UPDATE "GroupMembership" m SET "archivedAt" = COALESCE(g."updatedAt", m."joinedAt", CURRENT_TIMESTAMP) FROM "Group" g WHERE g."id" = m."groupId" AND g."status" = \'ARCHIVED\'');
        const rows = await tx.$queryRawUnsafe<Array<{ id: string; activeOfferingId: string | null; archivedAt: Date | null }>>('SELECT id, "activeOfferingId", "archivedAt" FROM "GroupMembership"');
        const byId = Object.fromEntries(rows.map(r => [r.id, r]));
        expect(byId['m-arch'].activeOfferingId).toBeNull();
        expect(byId['m-arch'].archivedAt).not.toBeNull();
        expect(byId['m-live'].activeOfferingId).toBe('off1');
        expect(byId['m-live'].archivedAt).toBeNull();
      });
    } finally {
      await db.groupChangeRequest.deleteMany({ where: { group: { offeringId: off.id } } });
      await db.submission.deleteMany({ where: { assignment: { offeringId: off.id } } });
      await db.assignment.deleteMany({ where: { offeringId: off.id } });
      await db.groupMembership.deleteMany({ where: { offeringId: off.id } });
      await db.group.deleteMany({ where: { offeringId: off.id } });
      await db.enrollment.deleteMany({ where: { offeringId: off.id } });
      await db.userRole.deleteMany({ where: { classId: cls.id } });
      await db.courseOffering.deleteMany({ where: { id: off.id } });
      await db.courseUnit.deleteMany({ where: { id: unit.id } });
      await db.classCohort.deleteMany({ where: { id: cls.id } });
      await db.academicTerm.deleteMany({ where: { id: term.id } });
      await db.user.deleteMany({ where: { institutionId: inst.id } });
      await db.institution.deleteMany({ where: { id: inst.id } });
    }
  }, 30000);

  it('matches simulation vs commit reapplication blocks, enforces institution scope, and supports idempotent retry after partial failure', async () => {
    const [{ commitImportEnrollment, ImportEnrollmentConflict }, { createOrJoinImportedGroup, ImportedGroupConflict }, { getImportEnrollmentBlockReason }] = await Promise.all([
      import('../lib/roster-import-enrollment'),
      import('../lib/group-membership'),
      import('../lib/enrollment-policy'),
    ]);

    const suffix = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    const inst = await db.institution.create({
      data: { name: `Synthetic Reconcile Inst ${suffix}`, code: `SYN-REC-${suffix}`.toUpperCase() },
    });
    const otherInst = await db.institution.create({
      data: { name: `Synthetic Other Inst ${suffix}`, code: `SYN-OTH-${suffix}`.toUpperCase() },
    });
    const term = await db.academicTerm.create({
      data: {
        institutionId: inst.id,
        name: `Term ${suffix}`,
        startDate: new Date('2026-01-01T00:00:00Z'),
        endDate: new Date('2026-06-01T00:00:00Z'),
      },
    });
    const cls = await db.classCohort.create({
      data: { institutionId: inst.id, name: `Class ${suffix}`, year: 2026 },
    });
    const unit = await db.courseUnit.create({
      data: { institutionId: inst.id, code: `REC-${suffix}`.toUpperCase(), title: 'Synthetic Reconciliation' },
    });
    const off = await db.courseOffering.create({
      data: { unitId: unit.id, termId: term.id, classId: cls.id, minGroupSize: 1, maxGroupSize: 4, enrollmentRequiresApproval: false },
    });

    try {
      const [actor, withdrawnReapply, retryStudent] = await Promise.all([
        db.user.create({
          data: {
            institutionId: inst.id,
            email: `actor-${suffix}@synthetic.example.test`,
            passwordHash: 'synthetic-hash',
            fullName: 'Synthetic Actor',
            studentNumber: `26ACT${suffix}`,
            registrationNumber: `26/U/ACT/${suffix.toUpperCase()}`,
          },
        }),
        db.user.create({
          data: {
            institutionId: inst.id,
            email: `reapply-${suffix}@synthetic.example.test`,
            passwordHash: 'synthetic-hash',
            fullName: 'Withdrawn Reapply',
            studentNumber: `26REA${suffix}`,
            registrationNumber: `26/U/REA/${suffix.toUpperCase()}`,
          },
        }),
        db.user.create({
          data: {
            institutionId: inst.id,
            email: `retry-${suffix}@synthetic.example.test`,
            passwordHash: 'synthetic-hash',
            fullName: 'Retry Student',
            studentNumber: `26RET${suffix}`,
            registrationNumber: `26/U/RET/${suffix.toUpperCase()}`,
          },
        }),
      ]);

      await db.enrollment.create({
        data: {
          studentId: withdrawnReapply.id,
          offeringId: off.id,
          status: 'WITHDRAWN',
          requiresReapplicationApproval: true,
        },
      });

      const savedReapply = await db.enrollment.findUnique({
        where: { studentId_offeringId: { studentId: withdrawnReapply.id, offeringId: off.id } },
        select: { status: true, requiresReapplicationApproval: true },
      });
      const expectedReason = getImportEnrollmentBlockReason(savedReapply, false);
      expect(expectedReason).toContain('Reapplication approval is required');

      await expect(commitImportEnrollment({
        offeringId: off.id,
        institutionId: inst.id,
        classId: cls.id,
        studentNumber: withdrawnReapply.studentNumber!,
        fullName: withdrawnReapply.fullName,
        email: withdrawnReapply.email,
        addClassRole: true,
        actorId: actor.id,
      })).rejects.toThrow(expectedReason!);

      // Cross-institution offering mismatch must reject cleanly without modifying enrollments.
      await expect(commitImportEnrollment({
        offeringId: off.id,
        institutionId: otherInst.id,
        classId: cls.id,
        studentNumber: `26X${suffix}`,
        fullName: 'Cross Tenant',
        email: `cross-${suffix}@synthetic.example.test`,
        passwordHash: 'synthetic-hash',
        addClassRole: false,
        actorId: actor.id,
      })).rejects.toBeInstanceOf(ImportEnrollmentConflict);

      // Idempotent retry after partial failure: enrollment commits, locked group fails, unlock & retry succeeds cleanly.
      const firstCommit = await commitImportEnrollment({
        offeringId: off.id,
        institutionId: inst.id,
        classId: cls.id,
        studentNumber: retryStudent.studentNumber!,
        fullName: retryStudent.fullName,
        email: retryStudent.email,
        addClassRole: true,
        actorId: actor.id,
      });
      expect(firstCommit).toEqual({ userId: retryStudent.id, created: true });

      const lockedGroup = await db.group.create({
        data: {
          offeringId: off.id,
          sequenceNumber: 1,
          name: 'Locked Group',
          leaderId: actor.id,
          status: 'FORMING',
          isOpen: true,
          isLocked: true,
        },
      });
      await expect(createOrJoinImportedGroup(off.id, retryStudent.id, 'Locked Group')).rejects.toBeInstanceOf(ImportedGroupConflict);

      await db.group.update({ where: { id: lockedGroup.id }, data: { isLocked: false } });
      const secondCommit = await commitImportEnrollment({
        offeringId: off.id,
        institutionId: inst.id,
        classId: cls.id,
        studentNumber: retryStudent.studentNumber!,
        fullName: retryStudent.fullName,
        email: retryStudent.email,
        addClassRole: true,
        actorId: actor.id,
      });
      expect(secondCommit).toEqual({ userId: retryStudent.id, created: false });
      expect(await db.enrollment.count({ where: { offeringId: off.id, studentId: retryStudent.id } })).toBe(1);

      const joined = await createOrJoinImportedGroup(off.id, retryStudent.id, 'Locked Group');
      expect(joined).toEqual({ joined: true });
      const savedMembership = await db.groupMembership.findUnique({
        where: { studentId_activeOfferingId: { studentId: retryStudent.id, activeOfferingId: off.id } },
      });
      expect(savedMembership?.groupId).toBe(lockedGroup.id);
    } finally {
      await db.groupChangeRequest.deleteMany({ where: { group: { offeringId: off.id } } });
      await db.groupMembership.deleteMany({ where: { offeringId: off.id } });
      await db.group.deleteMany({ where: { offeringId: off.id } });
      await db.enrollment.deleteMany({ where: { offeringId: off.id } });
      await db.userRole.deleteMany({ where: { classId: cls.id } });
      await db.courseOffering.deleteMany({ where: { id: off.id } });
      await db.courseUnit.deleteMany({ where: { id: unit.id } });
      await db.classCohort.deleteMany({ where: { id: cls.id } });
      await db.academicTerm.deleteMany({ where: { id: term.id } });
      await db.user.deleteMany({ where: { institutionId: { in: [inst.id, otherInst.id] } } });
      await db.institution.deleteMany({ where: { id: { in: [inst.id, otherInst.id] } } });
    }
  }, 30000);
});
