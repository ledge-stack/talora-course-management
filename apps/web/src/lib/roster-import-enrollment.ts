import { db } from '@talora/database';
import { enrollmentRequiresApproval } from './enrollment-policy';
import { importEmailConflict, importIdentifiersConflict, IMPORT_EMAIL_CONFLICT, IMPORT_IDENTIFIER_CONFLICT, normalizeImportEmail, normalizeImportRegistrationNumber, normalizeImportStudentNumber } from './roster-import-identifiers';

export class ImportEnrollmentConflict extends Error {}

type ImportEnrollment = {
  offeringId: string; institutionId: string; classId: string; studentNumber: string;
  fullName: string; email: string | null; registrationNumber?: string; passwordHash?: string;
  addClassRole: boolean; actorId: string;
};

/** Check policy and write a single row's account, enrollment and class role together. */
export async function commitImportEnrollment(input: ImportEnrollment) {
  const studentNumber = normalizeImportStudentNumber(input.studentNumber);
  const registrationNumber = input.registrationNumber ? normalizeImportRegistrationNumber(input.registrationNumber) || null : null;
  const email = input.email ? normalizeImportEmail(input.email) || null : null;
  if (!studentNumber) throw new ImportEnrollmentConflict('A student number is required.');
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      return await db.$transaction(async tx => {
        const offering = await tx.courseOffering.findUnique({
          where: { id: input.offeringId },
          select: { classId: true, enrollmentRequiresApproval: true, term: { select: { institutionId: true } } },
        });
        if (!offering || offering.classId !== input.classId || offering.term.institutionId !== input.institutionId)
          throw new ImportEnrollmentConflict('The offering changed. Review the import again.');
        const institution = await tx.institution.findUnique({ where: { id: input.institutionId }, select: { enrollmentRequiresApproval: true } });
        if (!institution) throw new ImportEnrollmentConflict('The institution is unavailable. Review the import again.');
        let user = await tx.user.findFirst({ where: { studentNumber, institutionId: input.institutionId }, select: { id: true, registrationNumber: true, email: true } });
        const registrationOwner = registrationNumber ? await tx.user.findFirst({ where: { registrationNumber, institutionId: input.institutionId }, select: { id: true } }) : null;
        if (importIdentifiersConflict(user, registrationOwner, registrationNumber)) throw new ImportEnrollmentConflict(IMPORT_IDENTIFIER_CONFLICT);
        const otherEmailOwner = email ? await tx.user.findFirst({ where: { email: { equals: email, mode: 'insensitive' }, ...(user ? { id: { not: user.id } } : {}) }, select: { id: true } }) : null;
        if (importEmailConflict(user, otherEmailOwner, email)) throw new ImportEnrollmentConflict(IMPORT_EMAIL_CONFLICT);
        const current = user ? await tx.enrollment.findUnique({ where: { studentId_offeringId: { studentId: user.id, offeringId: input.offeringId } }, select: { id: true, status: true } }) : null;
        if (current && current.status !== 'ACTIVE') throw new ImportEnrollmentConflict('Enrollment is not active. Review the request before assigning a group.');
        if (!current && enrollmentRequiresApproval(institution.enrollmentRequiresApproval, offering.enrollmentRequiresApproval))
          throw new ImportEnrollmentConflict('This offering requires enrollment approval. Review this student before assigning a group.');
        if (!user) {
          if (!email || !input.passwordHash) throw new ImportEnrollmentConflict('The student record changed. Review the import again.');
          user = await tx.user.create({ data: { institutionId: input.institutionId, fullName: input.fullName, studentNumber, email, passwordHash: input.passwordHash, registrationNumber, isActive: false, isEmailVerified: false }, select: { id: true, registrationNumber: true, email: true } });
        }
        if (!current) {
          const enrollment = await tx.enrollment.create({ data: { studentId: user.id, offeringId: input.offeringId, status: 'ACTIVE' }, select: { id: true } });
          await tx.enrollmentEvent.create({ data: { enrollmentId: enrollment.id, actorId: input.actorId, status: 'ACTIVE', action: 'ENROLLMENT_IMPORTED' } });
        }
        if (input.addClassRole) {
          const role = await tx.userRole.findFirst({ where: { userId: user.id, role: 'STUDENT', classId: input.classId }, select: { id: true } });
          if (!role) await tx.userRole.create({ data: { userId: user.id, role: 'STUDENT', classId: input.classId } });
        }
        return { userId: user.id, created: !current };
      }, { isolationLevel: 'Serializable' });
    } catch (error) {
      const prismaError = error as { code?: string; meta?: { target?: unknown } };
      const target = prismaError.meta?.target;
      const duplicateEnrollment = prismaError.code === 'P2002' && Array.isArray(target) && target.length === 2 && target.includes('studentId') && target.includes('offeringId');
      if (prismaError.code === 'P2034' || duplicateEnrollment) {
        if (attempt < 2) continue;
        throw new ImportEnrollmentConflict('Enrollment changed while importing. Review this row and try again.');
      }
      throw error;
    }
  }
  throw new ImportEnrollmentConflict('Enrollment changed while importing. Review this row and try again.');
}
