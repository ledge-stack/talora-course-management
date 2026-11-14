export const IMPORT_IDENTIFIER_CONFLICT = 'The student and registration numbers need administrator review.';

type StudentMatch = { id: string; registrationNumber: string | null } | null;

/** Avoid merging or silently overwriting two student-provided identifiers. */
export function importIdentifiersConflict(student: StudentMatch, registrationOwner: { id: string } | null, registrationNumber: string | null): boolean {
  if (!registrationNumber) return false;
  return Boolean((student && student.registrationNumber !== registrationNumber) || (registrationOwner && registrationOwner.id !== student?.id));
}
