export const IMPORT_IDENTIFIER_CONFLICT = 'The student and registration numbers need administrator review.';
export const IMPORT_EMAIL_CONFLICT = 'The email address needs administrator review.';

export const normalizeImportStudentNumber = (value: string) => value.replace(/\s+/g, '');
export const normalizeImportRegistrationNumber = (value: string) => value.replace(/\s+/g, '').toUpperCase();
export const normalizeImportEmail = (value: string) => value.trim().toLowerCase();

/** Return every row index that shares a non-empty identifier with another row. */
export function duplicateImportRowIndexes(rows: unknown[]): Set<number> {
  const studentRows = new Map<string, number[]>();
  const registrationRows = new Map<string, number[]>();
  const emailRows = new Map<string, number[]>();
  const record = (map: Map<string, number[]>, key: string, index: number) => {
    if (!key) return;
    const indexes = map.get(key);
    if (indexes) indexes.push(index);
    else map.set(key, [index]);
  };
  rows.forEach((row, index) => {
    if (!row || typeof row !== 'object' || Array.isArray(row)) return;
    const values = row as { studentNumber?: unknown; registrationNumber?: unknown; email?: unknown };
    if (typeof values.studentNumber === 'string') record(studentRows, normalizeImportStudentNumber(values.studentNumber), index);
    if (typeof values.registrationNumber === 'string') record(registrationRows, normalizeImportRegistrationNumber(values.registrationNumber), index);
    if (typeof values.email === 'string') record(emailRows, normalizeImportEmail(values.email), index);
  });
  const duplicates = new Set<number>();
  for (const map of [studentRows, registrationRows, emailRows]) {
    map.forEach(indexes => { if (indexes.length > 1) indexes.forEach(index => duplicates.add(index)); });
  }
  return duplicates;
}

export function importEmailConflict(student: { id: string; email: string } | null, otherOwner: { id: string } | null, email: string | null): boolean {
  if (!email) return false;
  return Boolean((student && normalizeImportEmail(student.email) !== email) || (otherOwner && otherOwner.id !== student?.id));
}

type StudentMatch = { id: string; registrationNumber: string | null } | null;

/** Avoid merging or silently overwriting two student-provided identifiers. */
export function importIdentifiersConflict(student: StudentMatch, registrationOwner: { id: string } | null, registrationNumber: string | null): boolean {
  if (!registrationNumber) return false;
  return Boolean((student && student.registrationNumber !== registrationNumber) || (registrationOwner && registrationOwner.id !== student?.id));
}
