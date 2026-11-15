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
    const committed = await (await executeImport(importRequest(false))).json();
    expect(committed.data.errors).toBe(2); expect(committed.data.enrolled).toBe(1);
    expect(await db.enrollment.count({ where: { offeringId, studentId: valid.id } })).toBe(1);
    expect(await db.user.count({ where: { institutionId, studentNumber: duplicateNumber } })).toBe(0);
  }, 30000);
});
