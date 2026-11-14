import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { db } from '@talora/database';
import { commitImportEnrollment, ImportEnrollmentConflict } from '../lib/roster-import-enrollment';
import { createGroupWithNextNumber } from '../lib/group-membership';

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
  const input = () => ({ offeringId, institutionId, classId, studentNumber, fullName: 'Synthetic Student', email: `student-${id}@example.test`, registrationNumber: `reg-${id}`, passwordHash: 'synthetic-hash', addClassRole: true, actorId });
  beforeAll(async () => {
    const institution = await db.institution.create({ data: { name: 'Synthetic institution', code: `test-${id}` } }); institutionId = institution.id;
    const term = await db.academicTerm.create({ data: { institutionId, name: 'Synthetic term', startDate: new Date('2026-01-01'), endDate: new Date('2026-12-31') } }); termId = term.id;
    const cohort = await db.classCohort.create({ data: { name: 'Synthetic class', year: 2026, institutionId } }); classId = cohort.id;
    const unit = await db.courseUnit.create({ data: { institutionId, code: `unit-${id}`, title: 'Synthetic course' } }); unitId = unit.id;
    const offering = await db.courseOffering.create({ data: { unitId, termId, classId } }); offeringId = offering.id;
    const actor = await db.user.create({ data: { institutionId, email: `actor-${id}@example.test`, fullName: 'Synthetic representative', passwordHash: 'synthetic-hash' } }); actorId = actor.id;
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
    const user = await db.user.create({ data: { institutionId, email: input().email, fullName: 'Synthetic Student', studentNumber, passwordHash: 'synthetic-hash' } });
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
});
